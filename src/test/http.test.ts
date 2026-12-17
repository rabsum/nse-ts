import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NseClient } from "../client.js";
import { HttpError } from "../http.js";
import { createFetch, HOMEPAGE_URL, jsonResponse, textResponse } from "./helpers.js";

const quoteBody = {
  info: { symbol: "INFY", companyName: "Infosys Limited" },
  metadata: { series: "EQ", lastUpdateTime: "17-Dec-2025 15:30:00" },
  priceInfo: {
    lastPrice: 1500.5,
    change: 12.25,
    pChange: 0.82,
    open: 1490,
    dayHigh: 1510,
    dayLow: 1485,
    previousClose: 1488.25,
    vwap: 1499.1,
    totalTradedVolume: 1000000,
  },
};

describe("HttpClient", () => {
  it("bootstraps cookies before calling an endpoint", async () => {
    const fake = createFetch((call) => {
      if (call.url === HOMEPAGE_URL) {
        return textResponse("<html></html>", 200, { "set-cookie": "nsit=abc123; Path=/" });
      }
      return jsonResponse(quoteBody);
    });

    const client = new NseClient({ fetch: fake.fetch, retries: 0 });
    const quote = await client.getEquityQuote("infy");

    assert.equal(quote.symbol, "INFY");
    assert.equal(quote.lastPrice, 1500.5);
    assert.equal(fake.calls.length, 2);
    assert.equal(fake.calls[0]?.url, HOMEPAGE_URL);
    assert.match(fake.calls[1]?.headers["cookie"] ?? "", /nsit=abc123/);
    assert.match(fake.calls[1]?.url ?? "", /symbol=INFY/);
  });

  it("retries transient server errors with backoff", async () => {
    let apiCalls = 0;
    const delays: number[] = [];
    const fake = createFetch((call) => {
      if (call.url === HOMEPAGE_URL) {
        return textResponse("<html></html>", 200, { "set-cookie": "nsit=abc123; Path=/" });
      }
      apiCalls += 1;
      if (apiCalls < 3) {
        return jsonResponse({ error: "temporary" }, 500);
      }
      return jsonResponse(quoteBody);
    });

    const client = new NseClient({
      fetch: fake.fetch,
      retries: 2,
      retryDelayMs: 0,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    const quote = await client.getEquityQuote("INFY");
    assert.equal(quote.symbol, "INFY");
    assert.equal(apiCalls, 3);
    assert.deepEqual(delays, [0, 0]);
  });

  it("does not retry non-retryable client errors", async () => {
    let apiCalls = 0;
    const fake = createFetch((call) => {
      if (call.url === HOMEPAGE_URL) {
        return textResponse("<html></html>", 200, { "set-cookie": "nsit=abc123; Path=/" });
      }
      apiCalls += 1;
      return jsonResponse({ error: "missing" }, 404);
    });

    const client = new NseClient({ fetch: fake.fetch, retries: 3, retryDelayMs: 0 });
    await assert.rejects(() => client.getEquityQuote("NOPE"), (error: unknown) => {
      assert.ok(error instanceof HttpError);
      assert.equal(error.status, 404);
      return true;
    });
    assert.equal(apiCalls, 1);
  });

  it("refreshes the session once when an endpoint is rejected", async () => {
    let bootstraps = 0;
    let apiCalls = 0;
    const fake = createFetch((call) => {
      if (call.url === HOMEPAGE_URL) {
        bootstraps += 1;
        return textResponse("<html></html>", 200, {
          "set-cookie": `nsit=session${bootstraps}; Path=/`,
        });
      }
      apiCalls += 1;
      if (apiCalls === 1) {
        return jsonResponse({ error: "unauthorised" }, 401);
      }
      return jsonResponse(quoteBody);
    });

    const client = new NseClient({ fetch: fake.fetch, retries: 0 });
    const quote = await client.getEquityQuote("INFY");

    assert.equal(quote.symbol, "INFY");
    assert.equal(bootstraps, 2);
    assert.equal(apiCalls, 2);
    assert.match(fake.calls[3]?.headers["cookie"] ?? "", /nsit=session2/);
  });
});
