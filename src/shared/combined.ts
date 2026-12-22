import { rankMetrics } from "./ratings.ts";

// Group positions run strongest first, whereas a higher rating is stronger.
export function groupRating(rank: number, of: number): number | null {
  if (!Number.isInteger(of) || of < 2 || !Number.isFinite(rank) || rank < 1 || rank > of) return null;
  return 1 + Math.round(98 * (of - rank) / (of - 1));
}

interface Components {
  symbol: string;
  strength: number | null;
  earnings: number | null;
  industry: number | null;
}

/** Rank equal-weight sums without rounding intermediate averages or imputing missing components. */
export function combinedRatings(rows: Iterable<Components>) {
  return rankMetrics(Array.from(rows, ({ symbol, strength, earnings, industry }) => ({
    symbol,
    combined: strength === null || earnings === null || industry === null
      ? null : strength + earnings + industry,
  })), ["combined"]);
}
