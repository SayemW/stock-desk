import { rankMetrics } from "./ratings.ts";
import type { CompanyRatings } from "./company-ratings.ts";
import type { Group } from "./groups.ts";
import type { RatingReport } from "./ratings.ts";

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
  /** The mean of the sales, margin and return-on-equity ranks a company has; null with none. */
  business: number | null;
}

/** Price strength and earnings count twice what the industry and the rest of the business do. */
export const COMBINED_WEIGHTS = { strength: 2, earnings: 2, industry: 1, business: 1 };
/** Where a company with no sales, margin or return figures stands on them. */
const NO_BUSINESS = 33;

/** Rank weighted sums without rounding intermediate averages or imputing missing components. */
export function combinedRatings(rows: Iterable<Components>) {
  return rankMetrics(Array.from(rows, ({ symbol, strength, earnings, industry, business }) => ({
    symbol,
    combined: strength === null || earnings === null || industry === null
      ? null
      : COMBINED_WEIGHTS.strength * strength + COMBINED_WEIGHTS.earnings * earnings + COMBINED_WEIGHTS.industry * industry +
        COMBINED_WEIGHTS.business * (business ?? NO_BUSINESS),
  })), ["combined"]);
}


function mean(ranks: (number | null)[]): number | null {
  const have = ranks.filter((rank) => rank !== null);
  return have.length ? have.reduce((sum, rank) => sum + rank, 0) / have.length : null;
}

export function combine(groups: readonly Group[], prices: NonNullable<RatingReport>, companies: Pick<CompanyRatings, "ranks" | "counts">) {
  const industry = new Map<string, number | null>();
  for (const group of groups) {
    const rating = groupRating(group.rank, group.of);
    for (const member of group.members) industry.set(member.symbol, rating);
  }
  const scores = combinedRatings(Object.entries(companies.ranks).map(([symbol, row]) => ({
    symbol, earnings: row.earnings, strength: prices.ratings[symbol]?.months12 ?? null,
    industry: industry.get(symbol) ?? null,
    business: mean([row.sales, row.margin, row.roe]),
  })));
  const combined = Object.fromEntries(Array.from(scores, ([symbol, row]) => [symbol, row.combined]));
  return {
    date: prices.date,
    industry: Object.fromEntries(industry),
    combined,
    count: Object.values(combined).filter(rank => rank !== null).length,
  };
}

export type Grades = CompanyRatings & { strength?: ReturnType<typeof combine> };
