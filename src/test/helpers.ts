import type { FetchLike } from "../fetch.js";

export interface RecordedCall {
  url: string;
  init: RequestInit | undefined;
  headers: Record<string, string>;
}

export interface FakeFetch {
  fetch: FetchLike;
  calls: RecordedCall[];
}

function normaliseHeaders(headers: RequestInit["headers"]): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headers) {
    return result;
  }
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      result[key] = value;
    });
    return result;
  }
  if (Array.isArray(headers)) {
    for (const entry of headers as Array<[string, string]>) {
      result[entry[0]] = entry[1];
    }
    return result;
  }
  for (const [key, value] of Object.entries(headers)) {
    result[key] = Array.isArray(value) ? value.join(", ") : String(value);
  }
  return result;
}

/**
 * Builds a deterministic fetch double that records every request.
 */
export function createFetch(
  handler: (call: RecordedCall, index: number) => Response | Promise<Response>,
): FakeFetch {
  const calls: RecordedCall[] = [];
  const fetchImpl = (async (input: Parameters<FetchLike>[0], init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const call: RecordedCall = { url, init, headers: normaliseHeaders(init?.headers) };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as FetchLike;

  return { fetch: fetchImpl, calls };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export function textResponse(
  body: string,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, { status, headers });
}

export const HOMEPAGE_URL = "https://www.nseindia.com/";
