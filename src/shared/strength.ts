// Rates every stock's price strength over 3, 6 and 12 months, now and as it was before.
import { countBelow, RANKED, ratingAmong, SHOWN, STRENGTH, type Weighted } from "./formulas.ts";
import type { Listed } from "./company-shares.ts";
import { countRated } from "./ratings.ts";
import { daysBetween } from "./periods.ts";
import { hasVolume } from "./volume.ts";
import type { Bar } from "./types.ts";

const PERIODS = ["months3", "months6", "months12"] as const;
export type Rating = Record<(typeof PERIODS)[number], number | null>;

type PriceBar = Pick<Bar, "time" | "close" | "volume"> & Partial<Pick<Bar, "high" | "low">>;

/** One of the things rated against each other: its change over each period, in the order of the weights. */
export interface Changes {
  key: string;
  changes: readonly number[];
  /** False for one that gets a rating, but isn't among those that are ranked. */
  ranked: boolean;
  /** False for one that others' changes aren't placed against, as it's too young. */
  placed: boolean;
}

/**
 * Each one's place on every period's change, weighted and added up. Places are how many of those
 * placed against changed less, so the sums are whole numbers and equal ones are really equal.
 */
export function placeSums(rows: readonly Changes[], rule: Weighted): Map<string, number> {
  const sums = new Map(rows.map((row) => [row.key, 0]));
  rule.forEach(([, weight], i) => {
    const sorted = Float64Array.from(rows.filter((row) => row.placed), (row) => row.changes[i]!).sort();
    for (const row of rows) sums.set(row.key, sums.get(row.key)! + weight * countBelow(sorted, row.changes[i]!));
  });
  return sums;
}

/** 1 to 99 by those sums; nothing without others to compare with. */
export function strengthRatings(rows: readonly Changes[], rule: Weighted): Map<string, number> {
  const sums = placeSums(rows, rule);
  const sorted = Float64Array.from(rows.filter((row) => row.ranked), (row) => sums.get(row.key)!).sort();
  return sorted.length < 2 ? new Map() : new Map([...sums].map(([key, sum]) => [key, ratingAmong(countBelow(sorted, sum), sorted.length)]));
}

/** How far back the earlier ratings of the side panel are, in trading days. */
export const priorSessions = [5, 20, 126, 252] as const;
/** All the days that any of the ratings looks at. */
const REACH = priorSessions.at(-1)! + RANKED.sessions + 1;

/** A stock's closes and volumes on the benchmark's days: a day it missed has the last close and no volume, and NaN is a volume that isn't known. */
export function onDays(bars: readonly PriceBar[], days: ReadonlyMap<string, number>) {
  const close = new Float64Array(days.size), volume = new Float64Array(days.size);
  let first = -1;
  for (const bar of bars) {
    const at = days.get(bar.time);
    if (at === undefined || !Number.isFinite(bar.close) || bar.close <= 0) continue;
    if (first < 0 || at < first) first = at;
    close[at] = bar.close;
    volume[at] = hasVolume(bar) ? bar.volume : NaN;
  }
  if (first < 0) return null;
  for (let i = first + 1; i < close.length; i++) close[i] ||= close[i - 1]!;
  return { close, volume, first };
}
type Days = NonNullable<ReturnType<typeof onDays>>;

/**
 * The close over the close of each period before, the shortest period first. For a stock younger than
 * that, the first such period goes back to its first close, and in every longer one it hasn't changed.
 */
export function changesOver({ close, first }: Pick<Days, "close" | "first">, last: number, rule: Weighted): number[] {
  const whole = rule.filter(([sessions]) => sessions <= last - first).length;
  return rule.map(([sessions], i) => (i > whole ? 1 : close[last]! / close[Math.max(first, last - sessions)]!));
}

/** Whether a company is among those ranked on a day; `shares` is its share count, where there is one. */
export function ranksOn({ close, volume, first }: Days, last: number, shares: number | undefined): boolean {
  if (shares) return shares * close[Math.max(first, last - RANKED.before)]! >= RANKED.marketValue;
  const from = Math.max(first, last - 49);
  let dollars = 0, days = 0;
  for (let i = from; i <= last; i++) {
    if (Number.isNaN(volume[i])) continue;
    dollars += close[i]! * volume[i]!;
    days++;
  }
  return dollars / days >= RANKED.dollarsADay;
}

/** Whether it has traded for long enough on a day for others to be placed against it. */
export const isGrown = ({ first }: Pick<Days, "first">, last: number) => last - first >= RANKED.sessions;

/** Its first days may have come without a trade, or on another date by the source's clock. */
const LATE = 10;
/**
 * Whether days are missing from the front: the oldest one there is comes well after the first day of trading. Where the
 * source names no such day, nothing tells a new stock from an old one that has just come under a new symbol.
 */
function isCut(symbol: string, bars: readonly PriceBar[], { begun }: Listed): boolean {
  const day = begun?.get(symbol);
  return !!begun && (!day || (!!bars[0] && daysBetween(day, bars[0].time) > LATE));
}

/** Whether its rating would mislead: a halted stock's is about an old price. Others are still placed against it. */
function isUnshown(symbol: string, { close, volume }: Days, { blankChecks, outstanding }: Listed): boolean {
  const value = (outstanding.get(symbol) ?? Infinity) * close.at(-1)!;
  return blankChecks.has(symbol) || value < SHOWN.marketValue || volume.subarray(-SHOWN.sessions).every((v) => !v);
}

/** Takes one stock's bars at a time and keeps only its changes; `benchmark` says which days there were. */
export function strengthBuilder(benchmark: readonly { time: string }[], listed: Listed) {
  const calendar = benchmark.slice(-REACH).map((b) => b.time);
  const days = new Map(calendar.map((day, i) => [day, i]));
  const now = PERIODS.map(() => [] as Changes[]);
  const before = priorSessions.map(() => [] as Changes[]);
  const unshown = new Set<string>();

  function add(symbol: string, bars: readonly PriceBar[]) {
    const own = onDays(bars, days);
    if (!own) return;
    // Without its older days it would count as unchanged over the longer periods, as a young stock does.
    const cut = isCut(symbol, bars, listed), isShort = (last: number) => cut && !isGrown(own, last);
    if (isUnshown(symbol, own, listed) || isShort(calendar.length - 1)) unshown.add(symbol);
    const company = listed.companies.has(symbol) && !listed.blankChecks.has(symbol);
    const row = (last: number, rule: Weighted): Changes => {
      const ranked = company && last >= own.first && !isShort(last) && ranksOn(own, last, listed.outstanding.get(symbol));
      return { key: symbol, changes: changesOver(own, last, rule), ranked, placed: ranked && isGrown(own, last) };
    };
    const today = calendar.length - 1;
    PERIODS.forEach((period, i) => now[i]!.push(row(today, STRENGTH[period])));
    priorSessions.forEach((back, i) => {
      if (today - back >= own.first && !isShort(today - back)) before[i]!.push(row(today - back, STRENGTH.months12));
    });
  }

  function finish() {
    const date = calendar.at(-1);
    if (!date) return null;
    const rated = PERIODS.map((period, i) => strengthRatings(now[i]!, STRENGTH[period]));
    for (const symbol of unshown) for (const found of rated) found.delete(symbol);
    const ratings: Record<string, Rating> = Object.fromEntries(now[0]!.map(({ key }) =>
      [key, { months3: rated[0]!.get(key) ?? null, months6: rated[1]!.get(key) ?? null, months12: rated[2]!.get(key) ?? null }]));
    const prior = priorSessions.map((back, i) => {
      const ranks: Record<string, number | null> = Object.fromEntries(
        [...strengthRatings(before[i]!, STRENGTH.months12)].filter(([symbol]) => !unshown.has(symbol)));
      return { date: calendar.at(-1 - back) ?? null, ranks };
    });
    const ranked = now[0]!.filter((row) => row.ranked).length;
    return { date, ranked, counts: countRated(Object.values(ratings), PERIODS), prior, ratings };
  }

  return { add, finish };
}

export function ratingReport(histories: Iterable<readonly [string, readonly PriceBar[]]>, benchmark: readonly { time: string }[], listed: Listed) {
  const builder = strengthBuilder(benchmark, listed);
  for (const [symbol, bars] of histories) builder.add(symbol, bars);
  return builder.finish();
}
/** What the page asks of one stock beside its ratings of today. */
export interface Rated {
  /** The RS Rating on some earlier days, the latest first. */
  before: { date: string; rank: number | null }[];
  /** Why it has no rating for its earnings, where that is so. */
  unrated: string | null;
}

export const ratedBefore = (prior: NonNullable<RatingReport>["prior"], symbol: string): Rated["before"] =>
  prior.flatMap(({ date, ranks }) => (date ? [{ date, rank: ranks[symbol] ?? null }] : []));

export type RatingReport = ReturnType<typeof ratingReport>;
