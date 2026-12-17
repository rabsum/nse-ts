import type { FetchLike } from "./fetch.js";

export interface HttpClientOptions {
  /** Injectable fetch implementation. Defaults to the global fetch. */
  fetch?: FetchLike;
  /** Origin used for API requests. */
  baseUrl?: string;
  /** Page fetched first to obtain the NSE session cookies. */
  cookieUrl?: string;
  userAgent?: string;
  /** Number of retries after the first attempt. */
  retries?: number;
  retryDelayMs?: number;
  retryMaxDelayMs?: number;
  timeoutMs?: number;
  /** Injectable sleep, useful for deterministic tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
}

export class HttpError extends Error {
  readonly status: number;
  readonly url: string;
  readonly body: string | undefined;

  constructor(message: string, status: number, url: string, body?: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

const DEFAULT_BASE_URL = "https://www.nseindia.com";
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function readSetCookies(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const single = response.headers.get("set-cookie");
  return single ? [single] : [];
}

function parseCookie(pair: string): [string, string] | null {
  const withoutAttributes = pair.split(";", 1)[0]?.trim() ?? "";
  const separator = withoutAttributes.indexOf("=");
  if (separator <= 0) {
    return null;
  }
  const name = withoutAttributes.slice(0, separator).trim();
  const value = withoutAttributes.slice(separator + 1).trim();
  if (name === "") {
    return null;
  }
  return [name, value];
}

/**
 * Minimal cookie-aware HTTP client. It performs the NSE cookie bootstrap on
 * demand, retries transient failures with exponential backoff and refreshes
 * the session once when an authenticated endpoint is rejected.
 */
export class HttpClient {
  private readonly fetchImpl: FetchLike;
  private readonly baseUrl: string;
  private readonly cookieUrl: string;
  private readonly userAgent: string;
  private readonly retries: number;
  private readonly retryDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly timeoutMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly cookieJar = new Map<string, string>();

  constructor(options: HttpClientOptions = {}) {
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.cookieUrl = options.cookieUrl ?? `${this.baseUrl}/`;
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    this.retries = Math.max(0, options.retries ?? 2);
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? 250);
    this.retryMaxDelayMs = Math.max(0, options.retryMaxDelayMs ?? 4_000);
    this.timeoutMs = Math.max(0, options.timeoutMs ?? 15_000);
    this.sleep = options.sleep ?? defaultSleep;
  }

  get cookieHeader(): string {
    return [...this.cookieJar.entries()]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }

  get hasCookies(): boolean {
    return this.cookieJar.size > 0;
  }

  async bootstrap(): Promise<void> {
    const response = await this.fetchImpl(this.cookieUrl, {
      method: "GET",
      headers: this.defaultHeaders(),
      redirect: "follow",
    });

    if (!response.ok) {
      throw new HttpError(
        `NSE cookie bootstrap failed with status ${response.status}`,
        response.status,
        this.cookieUrl,
      );
    }

    for (const rawCookie of readSetCookies(response)) {
      const parsed = parseCookie(rawCookie);
      if (parsed) {
        this.cookieJar.set(parsed[0], parsed[1]);
      }
    }
  }

  async requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const url = this.buildUrl(path, options.query);
    let refreshed = false;
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        if (!this.hasCookies) {
          await this.bootstrap();
        }

        const response = await this.fetchWithTimeout(url, options.headers);

        if ((response.status === 401 || response.status === 403) && !refreshed) {
          refreshed = true;
          this.cookieJar.clear();
          await this.bootstrap();
          attempt -= 1;
          continue;
        }

        if (response.status === 429 || response.status >= 500) {
          const body = await safeText(response);
          const error = new HttpError(
            `Request to ${url} failed with status ${response.status}`,
            response.status,
            url,
            body,
          );
          if (attempt < this.retries) {
            lastError = error;
            await this.sleep(this.backoffDelay(attempt, response));
            continue;
          }
          throw error;
        }

        if (!response.ok) {
          const body = await safeText(response);
          throw new HttpError(
            `Request to ${url} failed with status ${response.status}`,
            response.status,
            url,
            body,
          );
        }

        const text = await response.text();
        if (text.trim() === "") {
          return undefined as T;
        }
        return JSON.parse(text) as T;
      } catch (error) {
        if (error instanceof HttpError) {
          throw error;
        }
        lastError = error;
        if (attempt < this.retries) {
          await this.sleep(this.backoffDelay(attempt));
          continue;
        }
        throw error;
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(`Request to ${url} failed`);
  }

  private defaultHeaders(): Record<string, string> {
    return {
      accept: "application/json, text/plain, */*",
      "accept-language": "en-US,en;q=0.9",
      "user-agent": this.userAgent,
    };
  }

  private buildUrl(
    path: string,
    query?: RequestOptions["query"],
  ): string {
    const base = /^https?:\/\//i.test(path)
      ? path
      : `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

    if (!query) {
      return base;
    }

    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) {
        continue;
      }
      search.set(key, String(value));
    }
    const queryString = search.toString();
    if (queryString === "") {
      return base;
    }
    return `${base}${base.includes("?") ? "&" : "?"}${queryString}`;
  }

  private async fetchWithTimeout(
    url: string,
    extraHeaders?: Record<string, string>,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      ...this.defaultHeaders(),
      ...(this.hasCookies ? { cookie: this.cookieHeader } : {}),
      ...extraHeaders,
    };

    if (this.timeoutMs === 0) {
      return this.fetchImpl(url, { headers, redirect: "follow" });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, {
        headers,
        redirect: "follow",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private backoffDelay(attempt: number, response?: Response): number {
    const retryAfter = response?.headers.get("retry-after");
    if (retryAfter) {
      const seconds = Number(retryAfter);
      if (Number.isFinite(seconds) && seconds >= 0) {
        return Math.min(this.retryMaxDelayMs, seconds * 1000);
      }
    }
    const exponential = this.retryDelayMs * 2 ** attempt;
    return Math.min(this.retryMaxDelayMs, exponential);
  }
}

async function safeText(response: Response): Promise<string | undefined> {
  try {
    return await response.text();
  } catch {
    return undefined;
  }
}
