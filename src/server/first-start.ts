// The first download of all stocks' prices takes most of an hour. What somebody is likely to look at comes
// first, what is there is ranked on the way, and the page can say how long the rest takes.
import { covers } from "./bulk.ts";
import { db } from "./db.ts";

/** Those on own lists, then the others by how many funds held them at the latest count, which comes with the published data. */
export function likelyFirst(symbols: readonly string[]): string[] {
  const funds = new Map(db.prepare("SELECT symbol, funds FROM owner_counts WHERE day = (SELECT max(day) FROM owner_quarters)").all().map((r) => [String(r.symbol), Number(r.funds)]));
  for (const { symbol } of db.prepare("SELECT symbol FROM watchlist_members").all()) funds.set(String(symbol), Infinity);
  const of = (symbol: string) => funds.get(symbol) ?? 0;
  return symbols.toSorted((a, b) => (of(a) === of(b) ? 0 : of(b) - of(a)));
}

const settledOnes = () => new Set(db.prepare("SELECT symbol FROM prices WHERE bars IS NOT NULL OR outcome = 'none'").all().map((r) => String(r.symbol)));

/** How many have whole days, of any age, or none to give. */
export const settled = (symbols: readonly string[]): number => symbols.length - unsettled(symbols).length;

/** Those still to be asked for. */
export function unsettled(symbols: readonly string[]): string[] {
  const have = settledOnes();
  return symbols.filter((s) => !have.has(s));
}

/** Whether the first download isn't over: also after a restart on the way. */
export const isFirst = (symbols: readonly string[]): boolean => !covers(settled(symbols), symbols.length);

/** After so many, and then after every 500, everything that needs all stocks is worked out from those there are. */
const EARLY = [100, 250];
export const isStep = (done: number) => EARLY.includes(done) || done % 500 === 0;

/** The pace of the first few says little. */
const TELLING = 20;

/** Minutes until all are there, by the pace so far; null while that says nothing. */
export const minutesLeft = (done: number, total: number, ms: number): number | null =>
  (done < TELLING ? null : Math.ceil(((total - done) * ms) / done / 60_000));
