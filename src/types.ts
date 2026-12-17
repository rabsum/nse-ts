/**
 * Public types returned by the SDK. Field values are normalised from the
 * upstream payloads: missing or unparseable values are reported as `null`
 * rather than being guessed.
 */

export interface EquityQuote {
  symbol: string;
  companyName: string | null;
  series: string | null;
  lastPrice: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  previousClose: number | null;
  vwap: number | null;
  volume: number | null;
  turnover: number | null;
  updatedAt: string | null;
}

export interface IndexQuote {
  name: string;
  last: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previousClose: number | null;
  volume: number | null;
  timestamp: string | null;
}

export interface OptionLeg {
  openInterest: number | null;
  changeInOpenInterest: number | null;
  volume: number | null;
  impliedVolatility: number | null;
  lastPrice: number | null;
  change: number | null;
  changePercent: number | null;
  bid: number | null;
  ask: number | null;
}

export interface OptionStrike {
  strike: number;
  expiry: string | null;
  ce: OptionLeg | null;
  pe: OptionLeg | null;
}

export interface OptionChain {
  symbol: string;
  expiryDates: string[];
  expiry: string | null;
  underlyingValue: number | null;
  timestamp: string | null;
  strikes: OptionStrike[];
}

export interface FiiDiiFlow {
  category: string;
  date: string | null;
  buyValue: number | null;
  sellValue: number | null;
  netValue: number | null;
}

export interface CorporateAnnouncement {
  symbol: string | null;
  company: string | null;
  subject: string | null;
  description: string | null;
  date: string | null;
  attachment: string | null;
}

export interface OptionChainOptions {
  /** Restrict strikes to a single expiry date as returned by NSE. */
  expiry?: string;
  /** Upstream segment to query. Inferred from known index symbols by default. */
  segment?: "indices" | "equities";
}
