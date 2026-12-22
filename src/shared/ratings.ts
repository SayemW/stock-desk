// Ranks stocks against each other, and their price strength now and in the past.
import { ratingAt, STRENGTH, yearStrength, type PriceAt } from "./formulas.ts";
import type { Bar } from "./types.ts";

const periods = ["months3", "months6", "months12"] as const;
export type Rating = Record<(typeof periods)[number], number | null>;

/** Each value's position among all of them, 0 for the lowest; ties share the middle of theirs. */
export function positions(values: readonly (readonly [symbol: string, value: number])[]): Map<string, number> {
  const sorted = [...values].sort((a, b) => a[1] - b[1]);
  const result = new Map<string, number>();
  for (let i = 0; i < sorted.length; ) {
    let end = i + 1;
    while (end < sorted.length && sorted[end]![1] === sorted[i]![1]) end++;
    const middle = (i + end - 1) / 2;
    for (; i < end; i++) result.set(sorted[i]![0], middle);
  }
  return result;
}

/** Rates each measure by itself, among the stocks that have it. A stock with no others to compare with has no rating. */
export function rankMetrics<K extends string>(
  rows: readonly (Record<K, number | null> & { symbol: string })[],
  keys: readonly K[],
) {
  const result = new Map<string, Record<K, number | null>>();
  for (const { symbol } of rows) {
    if (result.has(symbol)) throw new Error("Duplicate symbol " + symbol);
    result.set(symbol, Object.fromEntries(keys.map((key) => [key, null])) as Record<K, null>);
  }
  for (const key of keys) {
    const scores = rows.flatMap((row) => {
      const score: number | null = row[key];
      return score !== null && Number.isFinite(score) ? [[row.symbol, score] as const] : [];
    });
    if (scores.length < 2) continue;
    for (const [symbol, position] of positions(scores)) result.get(symbol)![key] = ratingAt(position, scores.length);
  }
  return result;
}

export function rankSnapshots(rows: readonly (Rating & { symbol: string })[]): Map<string, Rating> {
  return rankMetrics(rows, periods);
}

type PriceBar = Pick<Bar, "time" | "close">;

/** Goes by the benchmark's days, even if the stock missed a session or has newer prices. */
function priceLookup(bars: readonly PriceBar[], benchmark: readonly PriceBar[]): PriceAt {
  const prices = new Map(bars.map(({ time, close }) => [time, close]));
  return (sessionsAgo) => {
    const day = benchmark.at(-1 - sessionsAgo);
    const price = day && prices.get(day.time);
    return price !== undefined && Number.isFinite(price) && price > 0 ? price : null;
  };
}

const scoresFor = (at: PriceAt): Rating =>
  ({ months3: STRENGTH.months3(at), months6: STRENGTH.months6(at), months12: STRENGTH.months12(at) });

export function strengthScores(bars: readonly PriceBar[], benchmark: readonly PriceBar[]): Rating {
  return scoresFor(priceLookup(bars, benchmark));
}

export function relativeStrengthRatings(
  histories: Iterable<readonly [string, readonly PriceBar[]]>,
  benchmark: readonly PriceBar[],
): Map<string, Rating> {
  return rankSnapshots(Array.from(histories, ([symbol, bars]) => ({ symbol, ...strengthScores(bars, benchmark) })));
}

export const priorSessions = [5, 21, 126, 252] as const;

/** The strength ratings now and at `priorSessions`, from each stock's bars in turn. */
export function ratingsBuilder(benchmark: readonly PriceBar[]) {
  // The oldest snapshot needs 252 + 252 sessions before today.
  const previous = priorSessions.map(() => [] as { symbol: string; score: number | null }[]);
  const current: (Rating & { symbol: string })[] = [];
  return {
    add(symbol: string, bars: readonly PriceBar[]) {
      const at = priceLookup(bars, benchmark);
      current.push({ symbol, ...scoresFor(at) });
      priorSessions.forEach((back, i) => previous[i]!.push({ symbol, score: yearStrength((n) => at(back + n)) }));
    },
    /** Null without a day to rate for. */
    finish() {
      const date = benchmark.at(-1)?.time;
      if (!date) return null;
      const ratings = rankSnapshots(current);
      const prior = priorSessions.map((back, i) => {
        const ranks = rankMetrics(previous[i]!, ["score"]);
        return {
          date: benchmark.at(-1 - back)?.time ?? null,
          ranks: Object.fromEntries(Array.from(ranks, ([symbol, r]) => [symbol, r.score])),
        };
      });
      return { date, counts: countRated(ratings.values(), periods), prior, ratings: Object.fromEntries(ratings) };
    },
  };
}
export type RatingReport = ReturnType<ReturnType<typeof ratingsBuilder>["finish"]>;

export function ratingReport(histories: Iterable<[string, PriceBar[]]>, benchmark: PriceBar[]): RatingReport {
  const builder = ratingsBuilder(benchmark);
  for (const [symbol, bars] of histories) builder.add(symbol, bars);
  return builder.finish();
}

/** How many stocks have each rating. */
export function countRated<K extends string>(rows: Iterable<Record<K, number | null>>, keys: readonly K[]): Record<K, number> {
  const all = [...rows];
  return Object.fromEntries(keys.map((key) => [key, all.filter((row) => row[key] !== null).length])) as Record<K, number>;
}
