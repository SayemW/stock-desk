// The combined rating, from the ratings worked out before it.
import { combinedScore, groupRating, type Components } from "./formulas.ts";
import { rankMetrics } from "./ratings.ts";
import type { RatingReport } from "./strength.ts";
import type { CompanyRatings } from "./company-ratings.ts";
import type { Group } from "./groups.ts";

/** Ranks the scores as they are: rounding them first would make ties. */
export function combinedRatings(rows: Iterable<Components & { symbol: string }>) {
  return rankMetrics(Array.from(rows, (row) => ({ symbol: row.symbol, combined: combinedScore(row) })), ["combined"]);
}

export function combine(groups: readonly Group[], prices: NonNullable<RatingReport>, companies: Pick<CompanyRatings, "ranks" | "counts">) {
  const industry = new Map<string, number | null>();
  for (const group of groups) {
    const rating = groupRating(group.rank, group.of);
    for (const member of group.members) industry.set(member.symbol, rating);
  }
  const scores = combinedRatings(Object.entries(companies.ranks).map(([symbol, row]) => ({
    symbol,
    earnings: row.earnings,
    strength: prices.ratings[symbol]?.months12 ?? prices.hidden?.[symbol] ?? null,
    industry: industry.get(symbol) ?? null,
    // The middle of the letter's fifth, on the scale of the others.
    business: row.business === null ? null : 10 + 20 * "EDCBA".indexOf(row.business),
  })));
  const combined = Object.fromEntries(Array.from(scores, ([symbol, row]) => [symbol, row.combined]));
  return {
    date: prices.date,
    industry: Object.fromEntries(industry),
    combined,
    count: Object.values(combined).filter((rank) => rank !== null).length,
  };
}

export type Grades = CompanyRatings & { strength?: ReturnType<typeof combine> };
