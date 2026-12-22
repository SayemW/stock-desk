import type { Bar } from "./types.ts";
const periods = ["months3", "months6", "months12"] as const;
export type Rating = Record<(typeof periods)[number], number | null>;

function valid(price: number | null): price is number {
  return price !== null && Number.isFinite(price) && price > 0;
}

// Rank each horizon independently. Map the lowest through highest positions
// to 1..99, sharing the midpoint of tied positions. No peers means no rank.
export function rankSnapshots(rows: readonly (Rating & { symbol: string })[]): Map<string, Rating> {
  return rankMetrics(rows, periods);
}

export function rankMetrics<K extends string>(
  rows: readonly (Record<K, number | null> & { symbol: string })[],
  keys: readonly K[],
) {
  const result = new Map<string, Record<K, number | null>>();
  for (const { symbol } of rows) {
    if (result.has(symbol)) throw new Error("Duplicate symbol " + symbol);
    const empty = {} as Record<K, number | null>;
    for (const key of keys) empty[key] = null;
    result.set(symbol, empty);
  }
  for (const period of keys) {
    const scores: { symbol: string; ratio: number }[] = [];
    for (const row of rows) {
      const ratio = row[period];
      if (ratio !== null && Number.isFinite(ratio)) scores.push({ symbol: row.symbol, ratio });
    }
    if (scores.length < 2) continue;
    scores.sort((a, b) => a.ratio - b.ratio);
    for (let i = 0; i < scores.length;) {
      let end = i + 1;
      while (end < scores.length && scores[end].ratio === scores[i].ratio) end++;
      const midpoint = (i + end - 1) / 2;
      const rank = 1 + Math.round((98 * midpoint) / (scores.length - 1));
      for (; i < end; i++) result.get(scores[i].symbol)![period] = rank;
    }
  }
  return result;
}

type PriceBar = Pick<Bar, "time" | "close">;

// Use the benchmark calendar even if the stock missed a session or has newer prices.
export function strengthScores(bars: readonly PriceBar[], benchmark: readonly PriceBar[]): Rating {
  return scoresFor(priceLookup(bars, benchmark));
}

function priceLookup(bars: readonly PriceBar[], benchmark: readonly PriceBar[]) {
  const prices = new Map(bars.map(({ time, close }) => [time, close]));
  return (offset: number) => {
    const day = benchmark.at(-1 - offset);
    const price = day && prices.get(day.time);
    return price !== undefined && valid(price) ? price : null;
  };
}

function scoresFor(at: (offset: number) => number | null): Rating {
  const latest = at(0);
  if (latest === null) return { months3: null, months6: null, months12: null };

  // Include today's close. A gap invalidates only windows that need that price.
  function versusAverage(days: number, close: number) {
    let total = 0;
    for (let i = 0; i < days; i++) {
      const price = at(i);
      if (price === null) return null;
      total += price;
    }
    return close / (total / days);
  }

  return { months3: versusAverage(63, latest), months6: versusAverage(126, latest), months12: annualScore(at) };
}

function annualScore(at: (offset: number) => number | null) {
  const latest = at(0), p3 = at(63), p6 = at(126), p9 = at(189), p12 = at(252);
  return latest && p3 && p6 && p9 && p12
    ? (2 * (latest / p3 - 1) + (latest / p6 - 1) + (latest / p9 - 1) + (latest / p12 - 1)) / 5
    : null;
}

export function relativeStrengthRatings(
  histories: Iterable<readonly [string, readonly PriceBar[]]>,
  benchmark: readonly PriceBar[],
): Map<string, Rating> {
  return rankSnapshots(Array.from(histories, ([symbol, bars]) => ({
    symbol, ...strengthScores(bars, benchmark),
  })));
}

export const priorSessions = [5, 21, 126, 252] as const;

export function ratingReport(histories: Iterable<[string, PriceBar[]]>, benchmark: PriceBar[]) {
  const date = benchmark.at(-1)?.time;
  if (!date) return null;
  // Read each stock once. The oldest snapshot needs 252 + 252 prior sessions.

  const previous = priorSessions.map(() => [] as { symbol: string; score: number | null }[]);
  const current = [];
  for (const [symbol, bars] of histories) {
    const at = priceLookup(bars, benchmark);
    current.push({ symbol, ...scoresFor(at) });
    priorSessions.forEach((back, i) => previous[i].push({ symbol, score: annualScore(n => at(back + n)) }));
  }
  const ratings = rankSnapshots(current);
  const prior = priorSessions.map((back, i) => {
    const ranks = rankMetrics(previous[i], ["score"]);
    return {
      date: benchmark.at(-1 - back)?.time ?? null,
      ranks: Object.fromEntries(Array.from(ranks, ([symbol, r]) => [symbol, r.score])),
    };
  });
  const counts = { months3: 0, months6: 0, months12: 0 };
  for (const rating of ratings.values()) {
    for (const key of periods) if (rating[key] !== null) counts[key]++;
  }
  return { date, counts, prior, ratings: Object.fromEntries(ratings) };
}
export type RatingReport = ReturnType<typeof ratingReport>;
