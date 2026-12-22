// The combined rating, from the ratings worked out before it.
import { combinedScore, groupRating, ratingAmong, type Components } from "./formulas.ts";
import { volumePressure } from "./pressure.ts";
import { gradeScores } from "./ratings.ts";
import type { RatingReport } from "./strength.ts";
import type { CompanyRatings } from "./company-ratings.ts";
import type { Group } from "./groups.ts";
import type { Bar } from "./types.ts";

type FromPrices = Pick<Components, "buying" | "offHigh">;

/** Takes one stock's bars at a time, for what the combined rating needs of them besides the strength. */
export function priceParts() {
  const parts = new Map<string, FromPrices>();
  return {
    parts,
    add(symbol: string, bars: readonly Bar[]) {
      const last = bars.at(-1);
      if (!last) return;
      const high = bars.slice(-252).reduce((most, b) => Math.max(most, b.high), 0);
      parts.set(symbol, { buying: volumePressure(bars.filter((b) => !b.partial))?.grade ?? null, offHigh: last.close / high - 1 });
    },
  };
}

/** Rates the stocks that have both a strength and an earnings rating. */
export function combine(groups: readonly Group[], prices: NonNullable<RatingReport>, companies: Pick<CompanyRatings, "ranks">, parts: ReadonlyMap<string, FromPrices>) {
  const groupOf = new Map(groups.flatMap((group) => group.members.map((member) => [member.symbol, group] as const)));
  const scores = new Map<string, number>();
  for (const [symbol, { earnings, business }] of Object.entries(companies.ranks)) {
    const strength = prices.ratings[symbol]?.months12 ?? null, part = parts.get(symbol);
    if (strength === null || earnings === null || !part) continue;
    scores.set(symbol, combinedScore({ strength, earnings, quality: business, industry: groupOf.get(symbol) ?? null, ...part }));
  }
  const rated = gradeScores(scores, ratingAmong);
  return {
    date: prices.date,
    industry: Object.fromEntries(Array.from(groupOf, ([symbol, group]) => [symbol, groupRating(group.rank, group.of)])),
    combined: Object.fromEntries(Object.keys(companies.ranks).map((symbol) => [symbol, rated.get(symbol) ?? null])),
    count: rated.size,
  };
}

export type Grades = CompanyRatings & { strength?: ReturnType<typeof combine> };
