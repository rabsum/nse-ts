import { HttpClient, type HttpClientOptions } from "./http.js";
import {
  asArray,
  asRecord,
  asString,
  pickNumber,
  pickString,
} from "./parse.js";
import type {
  CorporateAnnouncement,
  EquityQuote,
  FiiDiiFlow,
  IndexQuote,
  OptionChain,
  OptionChainOptions,
  OptionLeg,
  OptionStrike,
} from "./types.js";

export interface NseClientOptions extends HttpClientOptions {}

const INDEX_SYMBOLS = new Set([
  "NIFTY",
  "BANKNIFTY",
  "FINNIFTY",
  "MIDCPNIFTY",
  "NIFTYNXT50",
]);

export interface AnnouncementQuery {
  /** Index to query, e.g. `equities` (default) or `sme`. */
  index?: string;
  /** Restrict to a symbol. */
  symbol?: string;
  /** Free-text search term accepted by the upstream endpoint. */
  subject?: string;
  /** Maximum number of rows to request. */
  limit?: number;
}

/**
 * Typed client for public NSE market-data endpoints.
 *
 * All network access goes through an injectable fetch, so the client can be
 * exercised entirely offline in tests.
 */
export class NseClient {
  private readonly http: HttpClient;

  constructor(options: NseClientOptions = {}) {
    this.http = new HttpClient(options);
  }

  /** Equity quote for a single symbol, e.g. `INFY`. */
  async getEquityQuote(symbol: string): Promise<EquityQuote> {
    const normalised = symbol.trim().toUpperCase();
    if (normalised === "") {
      throw new TypeError("symbol must be a non-empty string");
    }
    const payload = await this.http.requestJson<unknown>("/api/quote-equity", {
      query: { symbol: normalised },
    });
    return parseEquityQuote(normalised, payload);
  }

  /** Snapshot of every index published on the NSE all-indices endpoint. */
  async getIndices(): Promise<IndexQuote[]> {
    const payload = await this.http.requestJson<unknown>("/api/allIndices");
    return parseIndices(payload);
  }

  /**
   * Option chain for an index or equity symbol. Strikes are returned sorted
   * ascending and de-duplicated, each carrying normalised CE and PE legs.
   */
  async getOptionChain(
    symbol: string,
    options: OptionChainOptions = {},
  ): Promise<OptionChain> {
    const normalised = symbol.trim().toUpperCase();
    if (normalised === "") {
      throw new TypeError("symbol must be a non-empty string");
    }
    const segment =
      options.segment ??
      (INDEX_SYMBOLS.has(normalised) ? "indices" : "equities");
    const path =
      segment === "indices"
        ? "/api/option-chain-indices"
        : "/api/option-chain-equities";
    const payload = await this.http.requestJson<unknown>(path, {
      query: { symbol: normalised },
    });
    return parseOptionChain(normalised, payload, options);
  }

  /** Daily FII/DII cash-market flow rows. */
  async getFiiDii(): Promise<FiiDiiFlow[]> {
    const payload = await this.http.requestJson<unknown>("/api/fiidiiTradeReact");
    return parseFiiDii(payload);
  }

  /** Corporate announcements for equities (or another index). */
  async getCorporateAnnouncements(
    query: AnnouncementQuery = {},
  ): Promise<CorporateAnnouncement[]> {
    const params: Record<string, string | number> = {
      index: query.index ?? "equities",
    };
    if (query.symbol) {
      params["symbol"] = query.symbol.trim().toUpperCase();
    }
    if (query.subject) {
      params["subject"] = query.subject;
    }
    if (query.limit !== undefined) {
      params["limit"] = query.limit;
    }
    const payload = await this.http.requestJson<unknown>(
      "/api/corporate-announcements",
      { query: params },
    );
    return parseAnnouncements(payload);
  }
}

export function parseEquityQuote(symbol: string, payload: unknown): EquityQuote {
  const root = asRecord(payload);
  const info = asRecord(root?.["info"]);
  const metadata = asRecord(root?.["metadata"]);
  const priceInfo = asRecord(root?.["priceInfo"]);
  const securityInfo = asRecord(root?.["securityInfo"]);

  return {
    symbol: pickString(info, "symbol") ?? pickString(metadata, "symbol") ?? symbol,
    companyName: pickString(info, "companyName", "company"),
    series: pickString(metadata, "series") ?? pickString(info, "series"),
    lastPrice: pickNumber(priceInfo, "lastPrice", "close"),
    change: pickNumber(priceInfo, "change"),
    changePercent: pickNumber(priceInfo, "pChange", "changePercent"),
    open: pickNumber(priceInfo, "open"),
    dayHigh: pickNumber(priceInfo, "dayHigh"),
    dayLow: pickNumber(priceInfo, "dayLow"),
    previousClose: pickNumber(priceInfo, "previousClose"),
    vwap: pickNumber(priceInfo, "vwap"),
    volume:
      pickNumber(priceInfo, "totalTradedVolume", "volume") ??
      pickNumber(securityInfo, "totalTradedVolume", "volume"),
    turnover: pickNumber(priceInfo, "totalTurnover", "turnover"),
    updatedAt:
      pickString(metadata, "lastUpdateTime") ?? pickString(root, "timestamp"),
  };
}

export function parseIndices(payload: unknown): IndexQuote[] {
  const root = asRecord(payload);
  const rows = asArray(root?.["data"]);
  const quotes: IndexQuote[] = [];

  for (const row of rows) {
    const record = asRecord(row);
    const name = pickString(record, "index", "indexName", "name");
    if (!name) {
      continue;
    }
    quotes.push({
      name,
      last: pickNumber(record, "last", "lastPrice"),
      change: pickNumber(record, "change"),
      changePercent: pickNumber(record, "percentChange", "pChange"),
      open: pickNumber(record, "open"),
      high: pickNumber(record, "high", "dayHigh"),
      low: pickNumber(record, "low", "dayLow"),
      previousClose: pickNumber(record, "previousClose"),
      volume: pickNumber(record, "volume", "totalTradedVolume"),
      timestamp: pickString(record, "timestamp", "lastUpdateTime"),
    });
  }

  return quotes;
}

function parseOptionLeg(value: unknown): OptionLeg | null {
  const record = asRecord(value);
  if (!record) {
    return null;
  }
  return {
    openInterest: pickNumber(record, "openInterest"),
    changeInOpenInterest: pickNumber(record, "changeinOpenInterest", "changeInOpenInterest"),
    volume: pickNumber(record, "totalTradedVolume", "volume"),
    impliedVolatility: pickNumber(record, "impliedVolatility", "iv"),
    lastPrice: pickNumber(record, "lastPrice"),
    change: pickNumber(record, "change"),
    changePercent: pickNumber(record, "pChange", "changePercent"),
    bid: pickNumber(record, "bidprice", "bid"),
    ask: pickNumber(record, "askPrice", "ask"),
  };
}

export function parseOptionChain(
  symbol: string,
  payload: unknown,
  options: OptionChainOptions = {},
): OptionChain {
  const root = asRecord(payload);
  const records = asRecord(root?.["records"]);

  const expiryDates = asArray(records?.["expiryDates"])
    .map((value) => asString(value))
    .filter((value): value is string => value !== null);

  const requestedExpiry = options.expiry?.trim();
  const expiry = requestedExpiry ?? expiryDates[0] ?? null;

  const rows = asArray(records?.["data"]);
  const selected =
    expiry === null
      ? rows
      : rows.filter((row) => asString(asRecord(row)?.["expiryDate"]) === expiry);
  const effectiveRows = selected.length > 0 ? selected : rows;

  const strikes = new Map<number, OptionStrike>();
  for (const row of effectiveRows) {
    const record = asRecord(row);
    const strike = pickNumber(record, "strikePrice", "strike");
    if (strike === null) {
      continue;
    }
    const existing = strikes.get(strike);
    const ce = parseOptionLeg(record?.["CE"]);
    const pe = parseOptionLeg(record?.["PE"]);
    const rowExpiry = pickString(record, "expiryDate");

    if (existing) {
      existing.ce = existing.ce ?? ce;
      existing.pe = existing.pe ?? pe;
      existing.expiry = existing.expiry ?? rowExpiry;
    } else {
      strikes.set(strike, { strike, expiry: rowExpiry, ce, pe });
    }
  }

  return {
    symbol,
    expiryDates,
    expiry,
    underlyingValue: pickNumber(records, "underlyingValue"),
    timestamp: pickString(records, "timestamp"),
    strikes: [...strikes.values()].sort((a, b) => a.strike - b.strike),
  };
}

export function parseFiiDii(payload: unknown): FiiDiiFlow[] {
  const root = asRecord(payload);
  const rows = Array.isArray(payload) ? payload : asArray(root?.["data"]);
  const flows: FiiDiiFlow[] = [];

  for (const row of rows) {
    const record = asRecord(row);
    const category = pickString(record, "category", "categoryName");
    if (!category) {
      continue;
    }
    flows.push({
      category,
      date: pickString(record, "date", "tradeDate"),
      buyValue: pickNumber(record, "buyValue", "buy"),
      sellValue: pickNumber(record, "sellValue", "sell"),
      netValue: pickNumber(record, "netValue", "net"),
    });
  }

  return flows;
}

export function parseAnnouncements(payload: unknown): CorporateAnnouncement[] {
  const root = asRecord(payload);
  const rows = Array.isArray(payload) ? payload : asArray(root?.["data"]);
  const announcements: CorporateAnnouncement[] = [];

  for (const row of rows) {
    const record = asRecord(row);
    announcements.push({
      symbol: pickString(record, "symbol", "scrip"),
      company: pickString(record, "sm_name", "comp", "companyName", "company"),
      subject: pickString(record, "subject", "desc"),
      description: pickString(record, "desc", "attchmntText", "description"),
      date: pickString(record, "an_dt", "date", "exchdisstime"),
      attachment: pickString(record, "attchmntFile", "attachment"),
    });
  }

  return announcements;
}
