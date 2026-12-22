// The one place that knows in which ready-made file a figure is, and works out from the files what the
// home server would answer. The rest of the page asks by the same addresses, wherever it runs.
import { INDEXES } from "../shared/market.ts";
import type { Rule, StockValues, Value } from "../shared/measure-types.ts";
import { AVERAGE_RISING, IN, MEASURES, parseKey, ruleKey } from "../shared/measures.ts";
import { lengthName } from "../shared/ready.ts";
import { REPORTS as TITLES } from "../shared/reports.ts";
import { search } from "../shared/search.ts";
import { fromTable, justReported, readAsked, readScreen, resultsExpected, rowOf, screen, topRated, trendReport, values, type Stocks } from "../shared/stocks.ts";
import { isTrend, TREND_REPORTS } from "../shared/trend-reports.ts";
import { makeAbout } from "./desk-stock.ts";
import { byNight, type GetFile, type Night } from "./night.ts";
import { Refused } from "./own.ts";

const UNITS = { d: "days", w: "weeks", m: "months" };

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

const ROW = ["priceDay", "partial", "epsEstimated"];
const PICKED = [...ROW, "price", "change", "avgVolume", "offHigh", "volumeVsAverage", "changeOver:12:m", "epsChange0", "salesChange0"];
/** What each report goes by, beside what its rows show. */
const REPORTS = {
  "just-reported": { keys: ["reported", "sinceResults", "resultsFiled"], of: justReported, column: undefined },
  expected: { keys: ["expected", "marketValue"], of: resultsExpected, column: "expected" },
  "top-rated": { keys: ["combined", "strength12", "earnings"], of: topRated, column: undefined },
};

async function reportOf(stocks: (wanted: Wanted) => Promise<Stocks>, name: string) {
  const whole = (found: ReturnType<typeof topRated>) => ({ ...found, expected: found.covered, complete: true });
  if (isTrend(name)) {
    const { title, rules } = TREND_REPORTS[name];
    return { ...whole(trendReport(await stocks({ keys: PICKED, needed: [...rules.map(ruleKey), AVERAGE_RISING] }), name)), column: AVERAGE_RISING, title };
  }
  const { keys, of, column } = REPORTS[name as keyof typeof REPORTS];
  return { ...whole(of(await stocks({ keys: [...PICKED, ...keys] }))), ...(column && { column }), title: TITLES[name as keyof typeof REPORTS] };
}

export function makeDesk(get: GetFile) {
  const ask = byNight(get), stocks = (wanted: Wanted) => ask((night) => stocksOf(night, wanted)), about = makeAbout(ask);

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
    const indexes = INDEXES.map(({ symbol, name }) => ({ symbol, name, exchange: "index" }));
    return search([...indexes, ...symbols.map((symbol, i) => ({ symbol, name: names[i]!, exchange: String(value(i, "exchange") ?? "") }))], text);
  }

  /** A row of a list, for a stock that isn't among those a screen or a report gave. */
  async function row(symbol: string) {
    const index = INDEXES.find((one) => one.symbol === symbol);
    if (index) return about.indexRow(index);
    const found = await stocks({ keys: PICKED }), i = found.symbols.indexOf(symbol);
    if (i < 0) throw new Refused(404, `There are no prices of ${symbol}`);
    return { ...rowOf(found, i), marketValue: found.value(i, "marketValue") ?? null, description: found.value(i, "description") ?? null };
  }

  /** The answer to what the page asks at `path`, or null where no file has it and a function is to be asked. */
  return function answer(path: string, payload?: unknown): Promise<unknown> | null {
    const [address = "", query = ""] = path.split("?"), [name, ...rest] = address.split("/").map(decodeURIComponent), arg = rest.join("/");
    const asked = new URLSearchParams(query);
    if (name === "reports") return Object.hasOwn(REPORTS, arg) || isTrend(arg) ? reportOf(stocks, arg) : null;
    if (name === "row") return row(arg);
    if (Object.hasOwn(about.answers, name!)) return about.answers[name as keyof typeof about.answers](arg);
    if (name === "values") return arg ? one(arg) : some(payload);
    if (name === "screen") return runScreen(payload);
    if (name === "search") return find(asked.get("q") ?? "");
    return name === "measures" ? Promise.resolve(MEASURES) : null;
  };
}
