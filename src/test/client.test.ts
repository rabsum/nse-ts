import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseAnnouncements,
  parseEquityQuote,
  parseFiiDii,
  parseIndices,
  parseOptionChain,
} from "../client.js";

describe("parseEquityQuote", () => {
  it("normalises nested price information", () => {
    const quote = parseEquityQuote("INFY", {
      info: { symbol: "INFY", companyName: "Infosys Limited" },
      metadata: { series: "EQ", lastUpdateTime: "17-Dec-2025 15:30:00" },
      priceInfo: {
        lastPrice: 1500.5,
        change: "12.25",
        pChange: "0.82",
        open: 1490,
        dayHigh: 1510,
        dayLow: 1485,
        previousClose: 1488.25,
        vwap: 1499.1,
        totalTradedVolume: "10,00,000",
        totalTurnover: "1500000000",
      },
    });

    assert.deepEqual(quote, {
      symbol: "INFY",
      companyName: "Infosys Limited",
      series: "EQ",
      lastPrice: 1500.5,
      change: 12.25,
      changePercent: 0.82,
      open: 1490,
      dayHigh: 1510,
      dayLow: 1485,
      previousClose: 1488.25,
      vwap: 1499.1,
      volume: 1000000,
      turnover: 1500000000,
      updatedAt: "17-Dec-2025 15:30:00",
    });
  });

  it("reports missing values as null", () => {
    const quote = parseEquityQuote("ABC", {});
    assert.equal(quote.symbol, "ABC");
    assert.equal(quote.lastPrice, null);
    assert.equal(quote.companyName, null);
  });
});

describe("parseIndices", () => {
  it("maps the all-indices payload", () => {
    const indices = parseIndices({
      data: [
        {
          index: "NIFTY 50",
          last: 24000.5,
          change: 100.25,
          percentChange: 0.42,
          open: 23900,
          high: 24050,
          low: 23880,
          previousClose: 23900.25,
        },
      ],
    });

    assert.equal(indices.length, 1);
    assert.deepEqual(indices[0], {
      name: "NIFTY 50",
      last: 24000.5,
      change: 100.25,
      changePercent: 0.42,
      open: 23900,
      high: 24050,
      low: 23880,
      previousClose: 23900.25,
      volume: null,
      timestamp: null,
    });
  });
});

const optionChainPayload = {
  records: {
    expiryDates: ["30-Jan-2025", "27-Feb-2025"],
    underlyingValue: 24000,
    timestamp: "17-Dec-2025 15:30:00",
    data: [
      {
        strikePrice: 24100,
        expiryDate: "30-Jan-2025",
        CE: {
          openInterest: 1200,
          changeinOpenInterest: 100,
          totalTradedVolume: 5000,
          impliedVolatility: 12.5,
          lastPrice: 80.5,
          change: 5.5,
          pChange: 7.3,
          bidprice: 80,
          askPrice: 81,
        },
        PE: {
          openInterest: 800,
          changeinOpenInterest: -50,
          totalTradedVolume: 3000,
          impliedVolatility: 13.1,
          lastPrice: 60.25,
        },
      },
      {
        strikePrice: 24000,
        expiryDate: "30-Jan-2025",
        CE: { openInterest: 2000, changeinOpenInterest: 200, impliedVolatility: 11.9 },
        PE: { openInterest: 1800, changeinOpenInterest: -20, impliedVolatility: 12.7 },
      },
      {
        strikePrice: 24500,
        expiryDate: "27-Feb-2025",
        CE: { openInterest: 300, changeinOpenInterest: 30, impliedVolatility: 14.2 },
        PE: { openInterest: 400, changeinOpenInterest: -10, impliedVolatility: 14.9 },
      },
    ],
  },
};

describe("parseOptionChain", () => {
  it("defaults to the nearest expiry and sorts strikes", () => {
    const chain = parseOptionChain("NIFTY", optionChainPayload);

    assert.deepEqual(chain.expiryDates, ["30-Jan-2025", "27-Feb-2025"]);
    assert.equal(chain.expiry, "30-Jan-2025");
    assert.equal(chain.underlyingValue, 24000);
    assert.deepEqual(
      chain.strikes.map((strike) => strike.strike),
      [24000, 24100],
    );
    const call = chain.strikes[1]?.ce;
    assert.equal(call?.openInterest, 1200);
    assert.equal(call?.changeInOpenInterest, 100);
    assert.equal(call?.impliedVolatility, 12.5);
    const put = chain.strikes[1]?.pe;
    assert.equal(put?.openInterest, 800);
    assert.equal(put?.changeInOpenInterest, -50);
  });

  it("honours an explicit expiry", () => {
    const chain = parseOptionChain("NIFTY", optionChainPayload, { expiry: "27-Feb-2025" });
    assert.equal(chain.expiry, "27-Feb-2025");
    assert.deepEqual(
      chain.strikes.map((strike) => strike.strike),
      [24500],
    );
  });
});

describe("parseFiiDii", () => {
  it("parses string values with thousands separators", () => {
    const flows = parseFiiDii([
      {
        category: "FII/FPI *",
        date: "17-Dec-2025",
        buyValue: "10,500.25",
        sellValue: "9,000.10",
        netValue: "1,500.15",
      },
    ]);

    assert.deepEqual(flows, [
      {
        category: "FII/FPI *",
        date: "17-Dec-2025",
        buyValue: 10500.25,
        sellValue: 9000.1,
        netValue: 1500.15,
      },
    ]);
  });
});

describe("parseAnnouncements", () => {
  it("maps announcement rows", () => {
    const announcements = parseAnnouncements([
      {
        symbol: "INFY",
        sm_name: "Infosys Limited",
        subject: "Board Meeting",
        desc: "Intimation of board meeting",
        an_dt: "17-Dec-2025",
        attchmntFile: "https://example.test/file.pdf",
      },
    ]);

    assert.deepEqual(announcements, [
      {
        symbol: "INFY",
        company: "Infosys Limited",
        subject: "Board Meeting",
        description: "Intimation of board meeting",
        date: "17-Dec-2025",
        attachment: "https://example.test/file.pdf",
      },
    ]);
  });
});
