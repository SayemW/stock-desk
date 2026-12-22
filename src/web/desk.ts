// The one place that knows in which ready-made file a figure is, and works out from the files what the
// home server would answer. The rest of the page asks by the same addresses, wherever it runs.
import { readTable, type ShortTable, type Table } from "../shared/files.ts";
import type { Rule, StockValues, Value } from "../shared/measure-types.ts";
import { IN, MEASURES, parseKey, ruleKey } from "../shared/measures.ts";
import { lengthName } from "../shared/ready.ts";
import { REPORTS as TITLES } from "../shared/reports.ts";
import { search } from "../shared/search.ts";
import { fromTable, justReported, readAsked, readScreen, resultsExpected, screen, topRated, values, type Stocks } from "../shared/stocks.ts";
import { Refused } from "./own.ts";

/**
 * Fetches one file by its name, and says so with a `Refused` of 404 where there is none. "first" is of
 * the newest night, and every other file of the same night as the "first" fetched last.
 */
export type GetFile = (name: string) => Promise<unknown>;

const UNITS = { d: "days", w: "weeks", m: "months" };
/** So often a question begins again where the night changes under it. */
const TRIES = 3;

/** The files are of different nights, or those of this night are gone. */
class Moved extends Error {}

/** What has been read of one night. */
class Night {
  #get: GetFile;
  #files = new Map<string, Promise<ShortTable>>();
  #first: Promise<Table> | null = null;

  constructor(get: GetFile) {
    this.#get = get;
  }

  /** Once for each file; one that failed is asked for again the next time. */
  #file(name: string): Promise<ShortTable> {
    const held = this.#files.get(name);
    if (held) return held;
    const asked = this.#get(name) as Promise<ShortTable>;
    this.#files.set(name, asked);
    asked.catch(() => this.#files.delete(name));
    return asked;
  }

  /** The first part has the stocks, the ratings and the usual columns. The others' columns are added to it. */
  table(): Promise<Table> {
    this.#first ??= this.#file("first").then(readTable);
    this.#first.catch(() => { this.#first = null; });
    return this.#first;
  }

  /**
   * The columns are put together by their place, and one new stock moves all places after it. So a
   * file of another night would show one stock's figure beside another's name.
   */
  async columns(name: string): Promise<Table["columns"]> {
    const { updated } = await this.table();
    const short = await this.#file(name).catch((error: unknown) => {
      throw error instanceof Refused && error.status === 404 ? new Moved() : error;
    });
    if (short.updated !== updated) throw new Moved();
    return readTable(short).columns;
  }
}

interface Wanted {
  /** Left blank where nobody has made them. */
  keys: readonly string[];
  /** Without one of these there is no answer: a rule can't be left out. */
  needed?: readonly string[];
  /** Whether files of a single length are worth fetching. */
  lengths?: boolean;
}

async function stocksOf(night: Night, { keys, needed = [], lengths = true }: Wanted): Promise<Stocks> {
  const table = await night.table();
  // The usual length of a period may be named or left out.
  const missing = (of: readonly string[]) => {
    const known = fromTable(table);
    return table.symbols.length ? of.filter((key) => !Object.hasOwn(table.columns, key) && known.value(0, key) === undefined) : [];
  };
  const all = [...new Set([...keys, ...needed])];
  if (missing(all).length) Object.assign(table.columns, await night.columns("table"));
  if (lengths) {
    await Promise.all(missing(all).map(async (key) => {
      const name = lengthName(key);
      if (name) table.columns[key] = Object.values(await night.columns(`period/${name}`))[0]!;
    }));
  }
  for (const key of missing(needed)) {
    const asked = parseKey(key);
    if (asked?.measure.period) throw new Error(`“${asked.measure.name}” isn't worked out for ${asked.n} ${UNITS[asked.unit]}. Please choose another length.`);
  }
  return fromTable(table);
}

/** The stocks of the night that the page has, or of a newer one where that is over. */
function makeTable(get: GetFile) {
  let night = new Night(get);
  return async function stocks(wanted: Wanted): Promise<Stocks> {
    for (let i = 0; i < TRIES; i++) {
      const asked = night;
      try {
        return await stocksOf(asked, wanted);
      } catch (error) {
        if (!(error instanceof Moved)) throw error;
        // Another question may have begun the new night already.
        if (night === asked) night = new Night(get);
      }
    }
    throw new Error("The figures are just being replaced. Please try again in a moment.");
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
    const found = of(await stocks({ keys: [...PICKED, ...keys] }));
    return { ...found, ...(column && { column }), title: TITLES[name as keyof typeof REPORTS], expected: found.covered, complete: true };
  }

  async function runScreen(payload: unknown) {
    const asked = readScreen(payload);
    if (typeof asked === "string") throw new Refused(400, asked);
    const ruled = asked.rules.filter((rule: Rule) => rule.measure !== IN).map(ruleKey);
    return screen(await stocks({ keys: [...ROW, ...asked.columns], needed: ruled }), asked);
  }

  async function some(payload: unknown, lengths = true) {
    const asked = readAsked(payload);
    if (typeof asked === "string") throw new Refused(400, asked);
    return values(await stocks({ keys: [...ROW, ...asked.ids], lengths }), asked);
  }

  /** Every measure of one stock. */
  async function one(symbol: string): Promise<StockValues> {
    const ids = MEASURES.map((m) => m.id), found = await some({ symbols: [symbol], ids }, false), [row] = found.rows;
    if (!row) throw new Refused(404, `There are no prices of ${symbol}`);
    const blank: Record<string, Value> = Object.fromEntries(ids.map((id) => [id, null]));
    return { asOf: row.priceDay, updated: found.updated, symbol, name: row.name, values: { ...blank, ...row.values } };
  }

  async function find(text: string) {
    const { symbols, names, value } = await stocks({ keys: [] });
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
