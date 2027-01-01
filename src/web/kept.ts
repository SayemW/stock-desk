// Recent answers are kept, so that going back and forth between stocks is immediate.
import { isGroup, type Groups } from "../shared/industry.ts";
import { INDEXES } from "../shared/market.ts";
import { withOwnRange } from "../shared/day-range.ts";
import { withOwnOpen } from "../shared/live.ts";
import type { StockValues } from "../shared/measure-types.ts";
import type { Financials, History, SymbolInfo } from "../shared/types.ts";
import { api, wholeHistory } from "./api.ts";

const FRESH = 5 * 60_000;
/** About fifteen stocks' worth: a long history alone takes megabytes. */
const MOST = 75;
const kept = new Map<string, { at: number; answer: Promise<unknown> }>();

export const enc = encodeURIComponent;

export const get = <T>(path: string): Promise<T> => remember(path, () => api<T>(path));

/** All of a stock's prices whatever day the page shows. */
export const getWhole = (symbol: string) => remember(`whole ${symbol}`, () => wholeHistory<History>(symbol));

function remember<T>(path: string, ask: () => Promise<T>): Promise<T> {
  const hit = kept.get(path);
  // Put back at the end, so that the one unused for longest is first.
  kept.delete(path);
  if (hit && Date.now() - hit.at < FRESH) {
    kept.set(path, hit);
    return hit.answer as Promise<T>;
  }
  const answer = ask();
  const entry = { at: Date.now(), answer };
  kept.set(path, entry);
  if (kept.size > MOST) kept.delete(kept.keys().next().value!);
  const drop = () => { if (kept.get(path) === entry) kept.delete(path); };
  // One that is only for until the figures are there is asked for again too.
  answer.then((value) => { if ((value as Partial<Financials> | null)?.coming) drop(); }, drop);
  return answer;
}

/** Everything kept is about the day the page shows, so it goes when that changes. */
export const forget = () => kept.clear();

/** A stock's ratings and measures, until all are ranked again. */
export const getValues = (symbol: string) => get<StockValues>(`values/${enc(symbol)}`);
export function forgetValues() {
  for (const path of kept.keys()) if (path.startsWith("values/")) kept.delete(path);
}

/** A stock's prices, each day with a range of its own; the opening price of a day still trading is by when they were fetched. */
export const getHistory = (symbol: string) => get<History>(`history/${enc(symbol)}`).then((all) => ({ ...all, bars: withOwnOpen(all.bars.map(withOwnRange), Date.parse(all.fetchedAt)) }));

/** Asks for a stock that is likely to be opened next: its first prices and figures come from other sites, and without ready-made files the rest from the server. */
export function expect(symbol: string) {
  const paths = [`history/${enc(symbol)}`, ...(symbol.startsWith("^") ? [] : [`financials/${enc(symbol)}`, `values/${enc(symbol)}`])];
  for (const path of paths) get(path).catch(() => {});
}

/** The S&P 500; null if it can't be had, which only costs what is compared with it. */
export const getIndex = () => getHistory("^GSPC").catch(() => null);

/** All industry groups, and the name of the report that lists them. */
export const getGroups = () => get<Groups>("groups");
export const ALL_GROUPS = "all-groups";

/** What stands where a stock's figures would, once they couldn't be had: a fund has none, else it's the error. */
export const fundOr = (symbol: string, said?: string) => async (error: Error) => {
  const fund = (await infoOf(symbol))?.fund;
  return fund ? said ?? fund : error.message;
};

/** What a stock, an index or an industry group is called, and where it's traded. */
export const infoOf = async (symbol: string): Promise<Pick<SymbolInfo, "name" | "exchange" | "fund"> | undefined> => {
  if (isGroup(symbol)) return { name: (await getGroups().catch(() => null))?.groups.find((g) => g.symbol === symbol)?.name ?? "", exchange: "industry group" };
  const index = INDEXES.find((i) => i.symbol === symbol);
  if (index) return { name: index.name, exchange: "index" };
  const found = await get<SymbolInfo[]>(`search?q=${enc(symbol)}&one=1`).catch(() => []);
  return found.find((s) => s.symbol === symbol);
};
