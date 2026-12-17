#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { NseClient } from "./client.js";
import type { FetchLike } from "./fetch.js";
import type {
  CorporateAnnouncement,
  EquityQuote,
  FiiDiiFlow,
  IndexQuote,
  OptionChain,
  OptionLeg,
} from "./types.js";

const VERSION = "0.1.0";

const VALUE_FLAGS = new Set(["expiry", "symbol", "index", "limit"]);
const BOOLEAN_FLAGS = new Set(["json", "help", "version"]);

export interface ParsedArgs {
  command: string | null;
  positionals: string[];
  options: Record<string, string>;
  json: boolean;
  help: boolean;
  version: boolean;
  errors: string[];
}

export interface CliDependencies {
  fetch?: FetchLike;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    command: null,
    positionals: [],
    options: {},
    json: false,
    help: false,
    version: false,
    errors: [],
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) {
      continue;
    }

    if (arg === "-h") {
      parsed.help = true;
      continue;
    }
    if (arg === "-v") {
      parsed.version = true;
      continue;
    }

    if (arg.startsWith("--")) {
      const body = arg.slice(2);
      const equals = body.indexOf("=");
      const name = equals === -1 ? body : body.slice(0, equals);
      const inlineValue = equals === -1 ? undefined : body.slice(equals + 1);

      if (name === "") {
        parsed.errors.push("Invalid empty option");
        continue;
      }

      if (BOOLEAN_FLAGS.has(name)) {
        if (name === "json") {
          parsed.json = inlineValue === undefined ? true : inlineValue !== "false";
        } else if (name === "help") {
          parsed.help = true;
        } else {
          parsed.version = true;
        }
        continue;
      }

      if (VALUE_FLAGS.has(name)) {
        if (inlineValue !== undefined) {
          parsed.options[name] = inlineValue;
          continue;
        }
        const next = argv[index + 1];
        if (next === undefined || next.startsWith("--")) {
          parsed.errors.push(`Option --${name} requires a value`);
          continue;
        }
        parsed.options[name] = next;
        index += 1;
        continue;
      }

      parsed.errors.push(`Unknown option --${name}`);
      continue;
    }

    if (parsed.command === null) {
      parsed.command = arg;
    } else {
      parsed.positionals.push(arg);
    }
  }

  return parsed;
}

export async function run(
  argv: string[],
  dependencies: CliDependencies = {},
): Promise<number> {
  const stdout = dependencies.stdout ?? ((text: string) => process.stdout.write(`${text}\n`));
  const stderr = dependencies.stderr ?? ((text: string) => process.stderr.write(`${text}\n`));
  const args = parseArgs(argv);

  if (args.version) {
    stdout(VERSION);
    return 0;
  }

  if (args.help || args.command === null) {
    stdout(usage());
    return args.errors.length > 0 ? 1 : 0;
  }

  if (args.errors.length > 0) {
    for (const error of args.errors) {
      stderr(error);
    }
    return 1;
  }

  const client = new NseClient({ fetch: dependencies.fetch });

  try {
    switch (args.command) {
      case "quote": {
        const symbol = args.positionals[0];
        if (!symbol) {
          stderr("Usage: nse quote <symbol> [--json]");
          return 1;
        }
        const quote = await client.getEquityQuote(symbol);
        emit(stdout, args.json, quote, formatQuote);
        return 0;
      }
      case "option-chain": {
        const symbol = args.positionals[0];
        if (!symbol) {
          stderr("Usage: nse option-chain <symbol> [--expiry <date>] [--json]");
          return 1;
        }
        const expiry = args.options["expiry"];
        const chain = await client.getOptionChain(symbol, expiry ? { expiry } : {});
        emit(stdout, args.json, chain, formatOptionChain);
        return 0;
      }
      case "fii-dii": {
        const flows = await client.getFiiDii();
        emit(stdout, args.json, flows, formatFiiDii);
        return 0;
      }
      case "indices": {
        const indices = await client.getIndices();
        emit(stdout, args.json, indices, formatIndices);
        return 0;
      }
      case "announcements": {
        const limit = args.options["limit"];
        const announcements = await client.getCorporateAnnouncements({
          ...(args.options["symbol"] ? { symbol: args.options["symbol"] } : {}),
          ...(args.options["index"] ? { index: args.options["index"] } : {}),
          ...(limit ? { limit: Number(limit) } : {}),
        });
        emit(stdout, args.json, announcements, formatAnnouncements);
        return 0;
      }
      default: {
        stderr(`Unknown command: ${args.command}`);
        stderr(usage());
        return 1;
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    stderr(`Error: ${message}`);
    return 1;
  }
}

function emit<T>(
  stdout: (text: string) => void,
  json: boolean,
  value: T,
  format: (value: T) => string,
): void {
  stdout(json ? JSON.stringify(value, null, 2) : format(value));
}

function usage(): string {
  return [
    "nse - typed NSE market data CLI",
    "",
    "Usage:",
    "  nse quote <symbol> [--json]",
    "  nse option-chain <symbol> [--expiry <date>] [--json]",
    "  nse fii-dii [--json]",
    "  nse indices [--json]",
    "  nse announcements [--symbol <symbol>] [--index <index>] [--limit <n>] [--json]",
    "",
    "Options:",
    "  --json       Print the normalised response as JSON",
    "  -h, --help   Show this help",
    "  -v, --version  Show the version",
  ].join("\n");
}

function number(value: number | null, digits = 2): string {
  return value === null ? "-" : value.toFixed(digits);
}

function signed(value: number | null, digits = 2): string {
  if (value === null) {
    return "-";
  }
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
}

function text(value: string | null): string {
  return value === null ? "-" : value;
}

function formatQuote(quote: EquityQuote): string {
  return [
    `${quote.symbol}${quote.companyName ? ` - ${quote.companyName}` : ""}`,
    `Last:      ${number(quote.lastPrice)}`,
    `Change:    ${signed(quote.change)} (${signed(quote.changePercent)}%)`,
    `Open:      ${number(quote.open)}`,
    `High:      ${number(quote.dayHigh)}`,
    `Low:       ${number(quote.dayLow)}`,
    `PrevClose: ${number(quote.previousClose)}`,
    `VWAP:      ${number(quote.vwap)}`,
    `Volume:    ${quote.volume === null ? "-" : quote.volume.toLocaleString("en-IN")}`,
    `Updated:   ${text(quote.updatedAt)}`,
  ].join("\n");
}

function formatIndices(indices: IndexQuote[]): string {
  const header = `${"Index".padEnd(28)} ${"Last".padStart(12)} ${"Change".padStart(12)} ${"%Chg".padStart(10)}`;
  const rows = indices.map((index) => {
    const name = index.name.length > 28 ? index.name.slice(0, 27) : index.name;
    return `${name.padEnd(28)} ${number(index.last).padStart(12)} ${signed(index.change).padStart(12)} ${signed(index.changePercent).padStart(10)}`;
  });
  return [header, ...rows].join("\n");
}

function leg(option: OptionLeg | null): string {
  if (!option) {
    return "-";
  }
  return `${number(option.openInterest, 0)}/${signed(option.changeInOpenInterest, 0)}/${number(option.impliedVolatility)}`;
}

function formatOptionChain(chain: OptionChain): string {
  const header = `${"Strike".padStart(10)} ${"CE OI/chg/IV".padStart(22)} ${"PE OI/chg/IV".padStart(22)}`;
  const rows = chain.strikes.map((strike) => {
    return `${number(strike.strike).padStart(10)} ${leg(strike.ce).padStart(22)} ${leg(strike.pe).padStart(22)}`;
  });
  const meta = [
    `${chain.symbol} option chain`,
    `Expiry: ${text(chain.expiry)}`,
    `Underlying: ${number(chain.underlyingValue)}`,
    "",
  ];
  return [...meta, header, ...rows].join("\n");
}

function formatFiiDii(flows: FiiDiiFlow[]): string {
  const header = `${"Category".padEnd(20)} ${"Date".padEnd(14)} ${"Buy".padStart(14)} ${"Sell".padStart(14)} ${"Net".padStart(14)}`;
  const rows = flows.map((flow) => {
    return [
      flow.category.padEnd(20),
      text(flow.date).padEnd(14),
      number(flow.buyValue).padStart(14),
      number(flow.sellValue).padStart(14),
      signed(flow.netValue).padStart(14),
    ].join(" ");
  });
  return [header, ...rows].join("\n");
}

function formatAnnouncements(announcements: CorporateAnnouncement[]): string {
  const header = `${"Symbol".padEnd(12)} ${"Date".padEnd(18)} Subject`;
  const rows = announcements.map((item) => {
    return `${text(item.symbol).padEnd(12)} ${text(item.date).padEnd(18)} ${text(item.subject)}`;
  });
  return [header, ...rows].join("\n");
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  run(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`Error: ${message}\n`);
      process.exitCode = 1;
    });
}
