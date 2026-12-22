// Ranks companies on their earnings, sales, margin and return on equity.
import { earningsScores } from "./earnings-rating.ts";
import { hasFigures, isRecent } from "./periods.ts";
import { countRated, rankMetrics } from "./ratings.ts";
import type { Company } from "./types.ts";

const metrics = ["earnings", "sales", "margin", "roe"] as const;

function ratio(income: number | null, base: number | null) {
  return income !== null && base !== null && base > 0 ? income / base : null;
}

function businessMetrics({ quarters, years, annual }: Company, today: number) {
  const quarter = quarters.at(-1);
  // The fiscal year that the annual figures are of.
  const year = years.findLast(hasFigures);
  const income = year && isRecent(year.end, today, 550) ? annual.netIncome : null;
  return {
    sales: quarter && isRecent(quarter.end, today, 200) ? quarter.salesChange : null,
    margin: ratio(income, year?.sales ?? null),
    roe: ratio(income, annual.equity),
  };
}

export function companyRatings(companies: Iterable<Company>, asOf = new Date().toISOString().slice(0, 10)) {
  const today = Date.parse(asOf);
  const all = [...companies];
  const earnings = earningsScores(all, asOf);
  const ranks = rankMetrics(all.map((company) => ({
    symbol: company.symbol,
    earnings: earnings.scores.get(company.symbol) ?? null,
    ...businessMetrics(company, today),
  })), metrics);
  return { ranks: Object.fromEntries(ranks), counts: countRated(ranks.values(), metrics), unrated: Object.fromEntries(earnings.unrated) };
}

export type CompanyRatings = ReturnType<typeof companyRatings>;
