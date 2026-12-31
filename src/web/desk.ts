// The one place that knows in which ready-made file a figure is, and works out from the files what the
// home server would answer. The rest of the page asks by the same addresses, wherever it runs.
import type { Quote } from "../shared/alerts.ts";
import { readBars } from "../shared/files.ts";
import { INDEXES } from "../shared/market.ts";
import { isGroup, readStocksOf, type Groups } from "../shared/industry.ts";
import type { Rule } from "../shared/measure-types.ts";
import { AVERAGE_RISING, IN, MEASURES, parseKey, ruleKey } from "../shared/measures.ts";
import { lengthName, type MarketFile } from "../shared/ready.ts";
import { LISTED, type ListedReports } from "../shared/ready-past.ts";
import { REPORTS as TITLES } from "../shared/reports.ts";
import { fromTable, justReported, listedReport, readAsked, readScreen, resultsExpected, rowOf, screen, topRated, trendReport, values, type Stocks } from "../shared/stocks.ts";
import { isTrend, TREND_REPORTS } from "../shared/trend-reports.ts";
import { isDay, sessionBy, type PastDay } from "../shared/past-day.ts";
import type { SymbolInfo } from "../shared/types.ts";
import { groupHistory, IN_GROUPS, inGroup, stocksReport } from "./desk-groups.ts";
import { makeAbout, type Ask } from "./desk-stock.ts";
import { byNight, type GetFile, type Night, type Nightly } from "./night.ts";
import { loadLater } from "./build.ts";
import { Refused } from "./own.ts";
import type { PastFiles, PastNight } from "./past-night.ts";

const UNITS = { d: "days", w: "weeks", m: "months" };

interface Wanted {
  /** Left blank where nobody has made them. */
  keys: readonly string[];
  /** Without one of these there is no answer: a rule can't be left out. */
  needed?: readonly string[];
}

async function stocksOf(night: Nightly, { keys, needed = [] }: Wanted): Promise<Stocks> {
  const table = await night.table();
  // The usual length of a period may be named or left out.
  const missing = (of: readonly string[]) => {
    const known = fromTable(table);
    return table.symbols.length ? of.filter((key) => !Object.hasOwn(table.columns, key) && known.value(0, key) === undefined) : [];
  };
  const all = [...new Set([...keys, ...needed])];
  if (missing(all).length) Object.assign(table.columns, await night.columns("table"));
  await Promise.all(missing(all).map(async (key) => {
    const name = lengthName(key);
    const [column] = name ? Object.values(await night.columns(`period/${name}`)) : [];
    if (column) table.columns[key] = column;
  }));
  for (const key of missing(needed)) {
    const asked = parseKey(key);
    if (asked?.measure.period) throw new Error(`“${asked.measure.name}” isn't worked out for ${asked.n} ${UNITS[asked.unit]}${night.day === null ? "" : " on past days"}. Please choose another length.`);
  }
  return fromTable(table);
}

const ROW = ["priceDay", "partial", "epsEstimated"];
const PICKED = [...ROW, "price", "change", "avgVolume", "offHigh", "volumeVsAverage", "changeOver:12:m", "epsChange0", "salesChange0"];
/** The ratings that every row of the table has. */
export interface Scores { combined: number | null; strength: number | null; earnings: number | null }
const NO_SCORES: Scores = { combined: null, strength: null, earnings: null };

/** The session the ratings are of, and those of each stock. */
function scoresIn({ asOf, symbols, value }: Stocks): { day: string | null; scores: (symbol: string) => Scores } {
  const places = new Map(symbols.map((symbol, i) => [symbol, i]));
  const rating = (i: number, key: string) => (value(i, key) ?? null) as number | null;
  return { day: asOf, scores: (symbol) => {
    const i = places.get(symbol);
    return i === undefined ? NO_SCORES : { combined: rating(i, "combined"), strength: rating(i, "strength12"), earnings: rating(i, "earnings") };
  } };
}

/** How far the downloads are: a night's set is made only when everything is there. */
function whole({ symbols, updated }: Stocks) {
  const all = { expected: symbols.length, loaded: symbols.length, noData: 0, failed: 0, running: false, complete: true };
  return { ...all, companies: all, ranking: false, looking: false, lateSince: null, ratingsFrom: null, night: updated };
}

const AVERAGES = ["vsAverage:50:d", "vsAverage:200:d"];

/** What each report goes by, beside what its rows show. */
const REPORTS = {
  "just-reported": { keys: ["reported", "sinceResults", "resultsFiled"], of: justReported, column: undefined },
  expected: { keys: ["expected", "marketValue"], of: resultsExpected, column: "expected" },
  "top-rated": { keys: ["combined", "strength12", "earnings"], of: topRated, column: undefined },
};

const isListed = (name: string): name is keyof ListedReports => (LISTED as readonly string[]).includes(name);

/** Whether the files answer this report. */
const isHere = (name: string) => Object.hasOwn(REPORTS, name) || isTrend(name) || isListed(name) || readStocksOf(name) !== null;

/** Which session a day stands for, and those beside it. */
async function pastDayOf(night: Nightly, asked: string) {
  if (!isDay(asked)) throw new Refused(400, "Not a day");
  const found = sessionBy(asked, readBars((await night.file<MarketFile>("market")).indexes["^GSPC"]!).map((b) => b.time));
  if (typeof found === "string") throw new Refused(404, found);
  return found;
}

async function reportOf(night: Nightly, name: string) {
  const stocks = (wanted: Wanted) => stocksOf(night, wanted);
  if (readStocksOf(name)) return stocksReport(...await Promise.all([stocks({ keys: IN_GROUPS }), night.file<Groups>("groups")]), name);
  const whole = (found: ReturnType<typeof topRated>) => ({ ...found, expected: found.covered, complete: true });
  if (isTrend(name)) {
    const { title, rules } = TREND_REPORTS[name];
    return { ...whole(trendReport(await stocks({ keys: PICKED, needed: [...rules.map(ruleKey), AVERAGE_RISING] }), name)), column: AVERAGE_RISING, title };
  }
  if (isListed(name)) {
    const [found, listed] = await Promise.all([stocks({ keys: PICKED }), night.file<ListedReports>("reports")]);
    return { ...whole(listedReport(found, listed[name])), title: TITLES[name] };
  }
  if (night.day !== null && name === "top-rated") throw new Refused(400, "The Composite and EPS Ratings aren't known for past days, so there are no top ratings");
  const { keys, of, column } = REPORTS[name as keyof typeof REPORTS];
  return { ...whole(of(await stocks({ keys: [...PICKED, ...keys] }))), ...(column && { column }), title: TITLES[name as keyof typeof REPORTS] };
}

/** All that can be found by its name, made once for each night. */
const listed = new WeakMap<readonly string[], SymbolInfo[]>();
function listOf({ symbols, names, value }: Stocks): SymbolInfo[] {
  const list = listed.get(symbols) ?? [
    ...INDEXES.map(({ symbol, name }) => ({ symbol, name, exchange: "index" })),
    ...symbols.map((symbol, i) => ({ symbol, name: names[i]!, exchange: String(value(i, "exchange") ?? "") })),
  ];
  listed.set(symbols, list);
  return list;
}

/** With `one`, a symbol is looked up, and a stock's doesn't wait for the funds. */
async function find(night: Nightly, query: URLSearchParams): Promise<SymbolInfo[]> {
  const text = query.get("q") ?? "", list = listOf(await stocksOf(night, { keys: [] }));
  const own = query.has("one") && list.find(({ symbol }) => symbol === text);
  return own ? [own] : (await loadLater()).findAll(night, list, text);
}

/** The last close and the averages that an alert may wait for. A price against its average says what that is. */
async function quotesIn(night: Nightly, symbols: readonly string[], { indexQuote, fundQuote }: Pick<ReturnType<typeof makeAbout>, "indexQuote" | "fundQuote">): Promise<Record<string, Quote>> {
  const found = await stocksOf(night, { keys: ["priceDay", "price", ...AVERAGES] }), places = new Map(found.symbols.map((symbol, i) => [symbol, i]));
  return Object.fromEntries(await Promise.all([...new Set(symbols)].map(async (symbol) => {
    if (INDEXES.some((index) => index.symbol === symbol)) return [symbol, await indexQuote(symbol)] as const;
    const i = places.get(symbol), price = i === undefined ? null : found.value(i, "price");
    if (i === undefined) return [symbol, await fundQuote(night, symbol)] as const;
    if (typeof price !== "number") return [symbol, null] as const;
    const [sma50, sma200] = AVERAGES.map((key) => {
      const off = found.value(i, key);
      return typeof off === "number" ? price / (1 + off / 100) : null;
    });
    return [symbol, { fetchedAt: Date.parse(found.updated ?? "") || 0, date: String(found.value(i, "priceDay")), price, sma50: sma50!, sma200: sma200! }] as const;
  })));
}

function answersBy(ask: Ask) {
  const stocks = (wanted: Wanted) => ask((night) => stocksOf(night, wanted)), about = makeAbout(ask);

  async function runScreen(payload: unknown) {
    const asked = readScreen(payload);
    if (typeof asked === "string") throw new Refused(400, asked);
    const ruled = asked.rules.filter((rule: Rule) => rule.measure !== IN).map(ruleKey);
    return screen(await stocks({ keys: [...ROW, ...asked.columns], needed: ruled }), asked);
  }

  async function some(payload: unknown) {
    const asked = readAsked(payload);
    if (typeof asked === "string") throw new Refused(400, asked);
    // With `beforeDay` come the last full day's sums, by which a row's volume moves with the live price.
    return values(await stocks({ keys: [...ROW, "beforeDay", ...asked.ids] }), asked);
  }

  /** A row of a list, for a stock that isn't among those a screen or a report gave. */
  async function row(symbol: string) {
    const index = INDEXES.find((one) => one.symbol === symbol);
    if (index) return about.indexRow(index);
    const found = await stocks({ keys: PICKED }), i = found.symbols.indexOf(symbol);
    if (i < 0) return about.fundRow(symbol);
    return { ...rowOf(found, i), marketValue: found.value(i, "marketValue") ?? null, description: found.value(i, "description") ?? null };
  }

  /** By the first part of the address, with what follows it and what is sent. Null where no file has it. */
  const answers: Record<string, (arg: string, payload: unknown, query: URLSearchParams) => Promise<unknown> | null> = {
    ...about.answers, row,
    "alert-quotes": (_, _payload, query) => ask((night) => quotesIn(night, query.getAll("symbol"), about)),
    /** Those of the symbols sent that no list has any more, or yet. */
    unlisted: (_, symbols) => ask(async (night) => (await loadLater()).unlistedOf(night, symbols as string[])),
    whole: about.whole,
    groups: () => ask((night) => night.file<Groups>("groups")),
    industry: (symbol) => stocks({ keys: IN_GROUPS }).then((found) => inGroup(found, symbol)),
    reports: (name) => (isHere(name) ? ask((night) => reportOf(night, name)) : null),
    values: (symbol, payload) => (symbol ? about.measures(symbol) : some(payload)),
    past: (_, _payload, query) => ask((night) => pastDayOf(night, query.get("day") ?? "")),
    screen: (_, payload) => runScreen(payload),
    search: (_, _payload, query) => ask((night) => find(night, query)),
    /** Those of the symbols sent that are stocks. */
    stocks: (_, symbols) => stocks({ keys: [] }).then((found) => (symbols as string[]).filter((symbol) => found.symbols.includes(symbol))),
    measures: () => Promise.resolve(MEASURES),
    status: () => stocks({ keys: [] }).then(whole),
    scores: () => stocks({ keys: ["combined", "strength12", "earnings"] }).then(scoresIn),
  };

  /** The answer to what the page asks at `path`, or null where no file has it and a function is to be asked. */
  return function answer(path: string, payload?: unknown): Promise<unknown> | null {
    const [address = "", query = ""] = path.split("?"), [name = "", ...rest] = address.split("/").map(decodeURIComponent);
    const [about = ""] = rest;
    // Of a group there are only its index and its place among the others.
    if (isGroup(about)) return name === "history" ? ask((night) => groupHistory(night, about)) : null;
    return Object.hasOwn(answers, name) ? answers[name]!(rest.join("/"), payload, new URLSearchParams(query)) : null;
  };
}

/** Past days whose answers are at hand, for stepping there and back. */
const DAYS = 3;

/** Without `past` nothing is answered for a past day. */
export function makeDesk(get: GetFile, past?: PastFiles) {
  const ask = byNight(get), latest = answersBy(ask), days = new Map<string, ReturnType<typeof answersBy>>();

  function onDay(day: string, files: PastFiles) {
    let made: { from: Night; cut: PastNight } | null = null;
    return answersBy((question) => ask(async (night) => {
      const later = await loadLater();
      // Another night knows of other splits.
      if (made?.from !== night) made = { from: night, cut: new later.PastNight(night, day, files) };
      return question(made.cut);
    }));
  }

  /** The page goes to a day only once that is there. At home it takes a while to make, and the page says so meanwhile. */
  async function dayFor(path: string) {
    const found = await latest(path) as PastDay;
    if (!past?.near) await answer("scores", undefined, found.day);
    return found;
  }

  function answer(path: string, payload?: unknown, day: string | null = null): Promise<unknown> | null {
    if (day === null) return path.startsWith("past?") ? dayFor(path) : latest(path, payload);
    if (!past) return null;
    const found = days.get(day) ?? onDay(day, past);
    days.delete(day);
    days.set(day, found);
    if (days.size > DAYS) days.delete(days.keys().next().value!);
    return found(path, payload);
  }
  return answer;
}
