// The one place that knows in which ready-made file a figure is, and works out from the files what the
// home server would answer. The rest of the page asks by the same addresses, wherever it runs.
import { readTable, type ShortTable, type Table } from "../shared/files.ts";
import type { Rule, StockValues, Value } from "../shared/measure-types.ts";
import { IN, MEASURES, parseKey, ruleKey } from "../shared/measures.ts";
import { REPORTS as TITLES } from "../shared/reports.ts";
import { search } from "../shared/search.ts";
import { fromTable, justReported, readAsked, readScreen, resultsExpected, screen, topRated, values, type Stocks } from "../shared/stocks.ts";
import { Refused } from "./own.ts";

/** Fetches one file of the night's set by its name, and says so with a `Refused` of 404 where there is none. */
export type GetFile = (name: string) => Promise<unknown>;

/** "changeOver:37:d" is in the file "period/changeOver-37d". */
const fileOf = (key: string) => {
  const { measure, n, unit } = parseKey(key)!;
  return `period/${measure.id}-${n}${unit}`;
};
const UNITS = { d: "days", w: "weeks", m: "months" };

/** The table of all stocks, read from as many files as a question needs. */
function makeTable(get: GetFile) {
  const files = new Map<string, Promise<unknown>>();
  /** Once for each file; one that failed is asked for again the next time. */
  function file<T>(name: string): Promise<T> {
    const held = files.get(name);
    if (held) return held as Promise<T>;
    const asked = get(name);
    files.set(name, asked);
    asked.catch(() => files.delete(name));
    return asked as Promise<T>;
  }

  /** What has been read so far, as one table: the first part has the ratings and the usual columns. */
  let table: Table | null = null;
  const read = new Set<string>();
  async function part(name: "first" | "table") {
    const short = await file<ShortTable>(name);
    if (read.has(name)) return;
    read.add(name);
    const next = readTable(short);
    table = table ? { ...table, columns: { ...table.columns, ...next.columns } } : next;
  }

  async function period(key: string) {
    const { measure, n, unit } = parseKey(key)!;
    try {
      const { columns } = readTable(await file<ShortTable>(fileOf(key)));
      table!.columns[key] = Object.values(columns)[0]!;
    } catch (error) {
      if (error instanceof Refused && error.status === 404) throw new Error(`“${measure.name}” isn't worked out for ${n} ${UNITS[unit]}. Please choose another length.`, { cause: error });
      throw error;
    }
  }

  /** The stocks, once every one of these keys can be answered. Without `lengths`, one that only a file of its own has is left out. */
  return async function stocks(keys: readonly string[], lengths = true): Promise<Stocks> {
    await part("first");
    // The usual length of a period may be named or left out.
    const missing = () => {
      const known = fromTable(table!);
      return table!.symbols.length ? keys.filter((key) => !Object.hasOwn(table!.columns, key) && known.value(0, key) === undefined) : [];
    };
    if (missing().length) await part("table");
    if (lengths) await Promise.all(missing().filter((key) => parseKey(key)?.measure.period).map(period));
    return fromTable(table!);
  };
}

const ROW = ["priceDay", "partial", "epsEstimated"];
const PICKED = [...ROW, "price", "change", "avgVolume", "offHigh", "volumeVsAverage", "changeOver:12:m", "epsChange0", "salesChange0"];
/** What each report goes by, beside what its rows show. */
const REPORTS = {
  "just-reported": { keys: ["reported", "sinceResults", "resultsFiled"], of: justReported, column: undefined },
  expected: { keys: ["expected", "marketValue"], of: resultsExpected, column: "expected" },
  "top-rated": { keys: ["combined", "strength12", "earnings"], of: topRated, column: undefined },
};

export function makeDesk(get: GetFile) {
  const stocks = makeTable(get);

  async function report(name: string) {
    const { keys, of, column } = REPORTS[name as keyof typeof REPORTS];
    const found = of(await stocks([...PICKED, ...keys]));
    return { ...found, ...(column && { column }), title: TITLES[name as keyof typeof REPORTS], expected: found.covered, complete: true };
  }

  async function runScreen(payload: unknown) {
    const asked = readScreen(payload);
    if (typeof asked === "string") throw new Refused(400, asked);
    const ruled = asked.rules.filter((rule: Rule) => rule.measure !== IN).map(ruleKey);
    return screen(await stocks([...ROW, ...asked.columns, ...ruled]), asked);
  }

  async function some(payload: unknown, lengths = true) {
    const asked = readAsked(payload);
    if (typeof asked === "string") throw new Refused(400, asked);
    return values(await stocks([...ROW, ...asked.ids], lengths), asked);
  }

  /** Every measure of one stock. */
  async function one(symbol: string): Promise<StockValues> {
    const ids = MEASURES.map((m) => m.id), found = await some({ symbols: [symbol], ids }, false), [row] = found.rows;
    if (!row) throw new Refused(404, `There are no prices of ${symbol}`);
    const blank: Record<string, Value> = Object.fromEntries(ids.map((id) => [id, null]));
    return { asOf: row.priceDay, updated: found.updated, symbol, name: row.name, values: { ...blank, ...row.values } };
  }

  async function find(text: string) {
    const { symbols, names, value } = await stocks([]);
    return search(symbols.map((symbol, i) => ({ symbol, name: names[i]!, exchange: String(value(i, "exchange") ?? "") })), text);
  }

  /** The answer to what the page asks at `path`, or null where no file has it and a function is to be asked. */
  return function answer(path: string, payload?: unknown): Promise<unknown> | null {
    const [address = "", query = ""] = path.split("?"), [name, ...rest] = address.split("/").map(decodeURIComponent), arg = rest.join("/");
    const asked = new URLSearchParams(query);
    if (name === "reports") return Object.hasOwn(REPORTS, arg) ? report(arg) : null;
    if (name === "values") return arg ? one(arg) : some(payload);
    if (name === "screen") return runScreen(payload);
    if (name === "search") return find(asked.get("q") ?? "");
    return name === "measures" ? Promise.resolve(MEASURES) : null;
  };
}
