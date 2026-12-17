import { NseClient, type NseClientOptions } from "./client.js";
import type { FetchLike } from "./fetch.js";

export { HttpClient, HttpError, type HttpClientOptions, type RequestOptions } from "./http.js";
export type { FetchLike } from "./fetch.js";
export {
  NseClient,
  parseAnnouncements,
  parseEquityQuote,
  parseFiiDii,
  parseIndices,
  parseOptionChain,
  type AnnouncementQuery,
  type NseClientOptions,
} from "./client.js";
export type {
  CorporateAnnouncement,
  EquityQuote,
  FiiDiiFlow,
  IndexQuote,
  OptionChain,
  OptionChainOptions,
  OptionLeg,
  OptionStrike,
} from "./types.js";

/** Convenience factory mirroring the CLI defaults. */
export function createClient(options: NseClientOptions & { fetch?: FetchLike } = {}): NseClient {
  return new NseClient(options);
}
