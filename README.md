# nse-ts

Typed TypeScript SDK and CLI for public NSE/BSE market-data endpoints.

- Strict TypeScript, Node 20+, **zero runtime dependencies** (uses built-in `fetch`)
- NSE cookie bootstrap and automatic session refresh
- Retries with exponential backoff for transient failures
- Typed, normalised responses for equity quotes, indices, option chains, FII/DII flows and corporate announcements
- Injectable `fetch`, so unit tests run fully offline against fixtures
- CLI with `--json` output for scripting

## Requirements

- Node.js 20 or newer

## Install

```bash
npm install nse-ts
```

Run the CLI without installing globally:

```bash
npx nse quote INFY
```

## CLI

```
nse quote <symbol> [--json]
nse option-chain <symbol> [--expiry <date>] [--json]
nse fii-dii [--json]
nse indices [--json]
nse announcements [--symbol <symbol>] [--index <index>] [--limit <n>] [--json]
```

Examples:

```bash
# Equity quote (human-readable)
nse quote INFY

# Machine-readable output
nse quote RELIANCE --json

# Option chain for a specific expiry
nse option-chain NIFTY --expiry 30-Jan-2025

# FII/DII cash-market flows
nse fii-dii --json

# All indices snapshot
nse indices

# Corporate announcements
nse announcements --symbol INFY --limit 10 --json
```

Use `nse --help` for the full command list. Every command supports `--json`
and exits non-zero on network or usage errors.

## SDK

```ts
import { createClient } from "nse-ts";

const client = createClient();

const quote = await client.getEquityQuote("INFY");
console.log(quote.lastPrice, quote.changePercent);

const indices = await client.getIndices();

const chain = await client.getOptionChain("NIFTY", { expiry: "30-Jan-2025" });
for (const strike of chain.strikes) {
  console.log(strike.strike, strike.ce?.openInterest, strike.pe?.openInterest);
}

const flows = await client.getFiiDii();
const announcements = await client.getCorporateAnnouncements({
  symbol: "INFY",
  limit: 20,
});
```

### API

| Method | Returns | Endpoint |
| --- | --- | --- |
| `getEquityQuote(symbol)` | `EquityQuote` | `/api/quote-equity` |
| `getIndices()` | `IndexQuote[]` | `/api/allIndices` |
| `getOptionChain(symbol, options?)` | `OptionChain` | `/api/option-chain-indices` |
| `getFiiDii()` | `FiiDiiFlow[]` | `/api/fiidiiTradeReact` |
| `getCorporateAnnouncements(query?)` | `CorporateAnnouncement[]` | `/api/corporate-announcements` |

Option-chain strikes are sorted ascending and de-duplicated. Each strike has
normalised CE and PE legs (`openInterest`, `changeInOpenInterest`, `volume`,
`impliedVolatility`, `lastPrice`, `change`, `changePercent`, `bid`, `ask`).
Missing upstream values are reported as `null` rather than guessed.

### Configuration

`createClient()` accepts the following options:

```ts
import { createClient } from "nse-ts";

const client = createClient({
  fetch: customFetch,      // inject a fetch implementation
  retries: 2,              // retries after the first attempt
  retryDelayMs: 250,       // base delay for exponential backoff
  retryMaxDelayMs: 4000,   // cap for the backoff delay
  timeoutMs: 15000,        // per-request timeout
  baseUrl: "https://www.nseindia.com",
  userAgent: "my-app/1.0",
});
```

### Offline testing with fixtures

All network access goes through the injected fetch, so tests need no network:

```ts
import { createClient } from "nse-ts";

const fetch = async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.endsWith("/")) {
    return new Response("<html></html>", {
      status: 200,
      headers: { "set-cookie": "nsit=test; Path=/" },
    });
  }
  return new Response(JSON.stringify({ info: { symbol: "INFY" } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
};

const client = createClient({ fetch, retries: 0 });
const quote = await client.getEquityQuote("INFY");
```

## Data notes

These endpoints are public but undocumented and may change without notice.
The client performs the NSE cookie bootstrap on demand and refreshes the
session once if a request is rejected. Respect upstream rate limits and use
this package for personal, informational use only. It is not affiliated with
NSE or BSE and does not provide investment advice.

## Development

```bash
npm install
npm run build
npm test
npm run typecheck
```

Tests use the Node.js built-in test runner and run entirely offline.

## License

MIT
