// Recent answers are kept, so that going back and forth between stocks is immediate.
import type { Groups } from "../shared/industry.ts";
import type { History } from "../shared/types.ts";
import { api, wholeHistory } from "./api.ts";

const FRESH = 5 * 60_000;
/** About fifteen stocks' worth: a long history alone takes megabytes. */
const MOST = 60;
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
  answer.catch(() => {
    if (kept.get(path) === entry) kept.delete(path);
  });
  return answer;
}

/** Everything kept is about the day the page shows, so it goes when that changes. */
export const forget = () => kept.clear();

export const getHistory = (symbol: string) => get<History>(`history/${enc(symbol)}`);

/** Asks for a stock that is likely to be opened next, whose first prices and figures come from other sites. */
export function expect(symbol: string) {
  const paths = [`history/${enc(symbol)}`, ...(symbol.startsWith("^") ? [] : [`financials/${enc(symbol)}`])];
  for (const path of paths) get(path).catch(() => {});
}

/** The S&P 500; null if it can't be had, which only costs what is compared with it. */
export const getIndex = () => getHistory("^GSPC").catch(() => null);

/** All industry groups, and the name of the report that lists them. */
export const getGroups = () => get<Groups>("groups");
export const ALL_GROUPS = "all-groups";
