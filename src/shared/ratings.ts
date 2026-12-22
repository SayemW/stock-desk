import type { Bar } from "./types.ts";
// Input is the full eligible stock universe, aligned to the same trading
// calendar. Use split-adjusted closes and leave missing observations null.
export type Snapshot = {
  symbol: string;
  close: number | null;
  months3: number | null;
  months6: number | null;
  months12: number | null;
};

const periods = ["months3", "months6", "months12"] as const;
export type Rating = Record<(typeof periods)[number], number | null>;

function valid(price: number | null): price is number {
  return price !== null && Number.isFinite(price) && price > 0;
}

// Rank each horizon independently. Map the lowest through highest positions
// to 1..99, sharing the midpoint of tied positions. No peers means no rank.
export function rankSnapshots(rows: readonly Snapshot[]): Map<string, Rating> {
  const result = new Map<string, Rating>();
  for (const { symbol } of rows) {
    if (result.has(symbol)) throw new Error("Duplicate symbol " + symbol);
    result.set(symbol, { months3: null, months6: null, months12: null });
  }
  for (const period of periods) {
    const scores: { symbol: string; ratio: number }[] = [];
    for (const row of rows) {
      const start = row[period];
      if (!valid(start) || !valid(row.close)) continue;
      const ratio = row.close / start;
      if (Number.isFinite(ratio)) scores.push({ symbol: row.symbol, ratio });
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

// Both histories and benchmark are daily bars sorted oldest first.
function closeOn(bars: readonly PriceBar[], date?: string): number | null {
  if (!date) return null;
  let low = 0,
    high = bars.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (bars[mid].time < date) low = mid + 1;
    else high = mid;
  }
  return bars[low]?.time === date ? bars[low].close : null;
}

// Approximate trading months by 21 sessions. Match exact dates to avoid
// comparing stale quotes or shifting lookbacks when a stock missed sessions.
export function relativeStrengthRatings(
  histories: Iterable<readonly [string, readonly PriceBar[]]>,
  benchmark: readonly PriceBar[],
): Map<string, Rating> {
  return rankSnapshots(
    Array.from(histories, ([symbol, bars]) => ({
      symbol,
      close: closeOn(bars, benchmark.at(-1)?.time),
      months3: closeOn(bars, benchmark.at(-64)?.time),
      months6: closeOn(bars, benchmark.at(-127)?.time),
      months12: closeOn(bars, benchmark.at(-253)?.time),
    })),
  );
}

export function ratingReport(histories: Iterable<[string, PriceBar[]]>, benchmark: PriceBar[]) {
  const date = benchmark.at(-1)?.time;
  if (!date) return null;
  const ratings = relativeStrengthRatings(histories, benchmark);
  const counts = { months3: 0, months6: 0, months12: 0 };
  for (const rating of ratings.values()) {
    for (const key of periods) if (rating[key] !== null) counts[key]++;
  }
  return { date, counts, ratings: Object.fromEntries(ratings) };
}
export type RatingReport = ReturnType<typeof ratingReport>;
