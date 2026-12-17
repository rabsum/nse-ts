import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseArgs, run } from "../cli.js";
import { createFetch, HOMEPAGE_URL, jsonResponse, textResponse } from "./helpers.js";

const quoteBody = {
  info: { symbol: "INFY", companyName: "Infosys Limited" },
  metadata: { series: "EQ" },
  priceInfo: { lastPrice: 1500.5, change: 12.25, pChange: 0.82 },
};

function bootstrapThen(body: unknown) {
  return createFetch((call) => {
    if (call.url === HOMEPAGE_URL) {
      return textResponse("<html></html>", 200, { "set-cookie": "nsit=abc123; Path=/" });
    }
    return jsonResponse(body);
  });
}

function capture() {
  const lines: string[] = [];
  return {
    lines,
    write: (text: string) => {
      lines.push(text);
    },
  };
}

describe("parseArgs", () => {
  it("parses commands, positionals and flags", () => {
    const args = parseArgs(["option-chain", "NIFTY", "--expiry", "30-Jan-2025", "--json"]);
    assert.equal(args.command, "option-chain");
    assert.deepEqual(args.positionals, ["NIFTY"]);
    assert.equal(args.options["expiry"], "30-Jan-2025");
    assert.equal(args.json, true);
    assert.deepEqual(args.errors, []);
  });

  it("supports inline option values", () => {
    const args = parseArgs(["quote", "INFY", "--json=false"]);
    assert.equal(args.json, false);
  });

  it("reports unknown options", () => {
    const args = parseArgs(["quote", "INFY", "--bogus"]);
    assert.equal(args.errors.length, 1);
  });
});

describe("run", () => {
  it("prints normalised JSON for quote", async () => {
    const out = capture();
    const fake = bootstrapThen(quoteBody);

    const code = await run(["quote", "infy", "--json"], {
      fetch: fake.fetch,
      stdout: out.write,
      stderr: out.write,
    });

    assert.equal(code, 0);
    const parsed = JSON.parse(out.lines.join("\n")) as { symbol: string; lastPrice: number };
    assert.equal(parsed.symbol, "INFY");
    assert.equal(parsed.lastPrice, 1500.5);
  });

  it("prints a human-readable quote", async () => {
    const out = capture();
    const fake = bootstrapThen(quoteBody);

    const code = await run(["quote", "INFY"], {
      fetch: fake.fetch,
      stdout: out.write,
      stderr: out.write,
    });

    assert.equal(code, 0);
    const output = out.lines.join("\n");
    assert.match(output, /INFY - Infosys Limited/);
    assert.match(output, /Last:\s+1500\.50/);
  });

  it("fails with usage when the symbol is missing", async () => {
    const out = capture();
    const code = await run(["quote"], {
      stdout: out.write,
      stderr: out.write,
    });
    assert.equal(code, 1);
    assert.match(out.lines.join("\n"), /Usage: nse quote/);
  });

  it("fails for unknown commands", async () => {
    const out = capture();
    const code = await run(["bogus"], {
      stdout: out.write,
      stderr: out.write,
    });
    assert.equal(code, 1);
    assert.match(out.lines.join("\n"), /Unknown command: bogus/);
  });

  it("prints help", async () => {
    const out = capture();
    const code = await run(["--help"], {
      stdout: out.write,
      stderr: out.write,
    });
    assert.equal(code, 0);
    assert.match(out.lines.join("\n"), /nse - typed NSE market data CLI/);
  });
});
