// Rates companies against each other on their earnings and on their business.
import { earningsGrowth, type Growth } from "./earnings-rating.ts";
import { BUSINESS_WEIGHTS, EARNINGS_MISSING, EARNINGS_WEIGHTS, fifth, ratingAmong } from "./formulas.ts";
import { growthOver, hasFigures, isRecent } from "./periods.ts";
import { countRated, gradeScores, scoresByPlace } from "./ratings.ts";
import type { Company, Period } from "./types.ts";

const over = (part: number | null | undefined, whole: number | null | undefined) =>
  part != null && whole != null && whole > 0 ? part / whole : null;

/** The mean of what there is. */
function mean(list: readonly (number | null | undefined)[]): number | null {
  const have = list.filter((x) => x != null);
  return have.length ? have.reduce((sum, x) => sum + x, 0) / have.length : null;
}

/** The figures of a company's business, all better the higher they are; null where missing or too old. */
export function businessFigures(company: Company, today: number): Record<keyof typeof BUSINESS_WEIGHTS, number | null> {
  const last = company.quarters.at(-1);
  const four: Period[] = last && isRecent(last.end, today, 200) ? company.quarters.slice(-4) : [];
  // The fiscal year that the annual figures are of.
  const latest = company.years.findLast(hasFigures);
  const year = latest && isRecent(latest.end, today, 550) ? latest : null;
  const { netIncome, equity } = company.annual;
  return {
    roe: year && over(netIncome, equity),
    roe5: year && mean((company.annuals ?? []).map((y) => over(y.netIncome, y.equity))),
    margin: mean(four.map((q) => q.margin)) ?? (year && percent(over(netIncome, year.sales))),
    salesQuarters: mean(four.map((q) => q.salesChange)),
    salesYear: year && year.salesChange,
    sales3: growthOver(company, "sales", 3, today),
    sales5: growthOver(company, "sales", 5, today),
  };
}

const percent = (share: number | null) => share && 100 * share;

export function companyRatings(companies: Iterable<Company>, asOf = new Date().toISOString().slice(0, 10)) {
  const today = Date.parse(asOf);
  const growth = new Map<string, Growth>();
  const business = new Map<string, ReturnType<typeof businessFigures>>();
  const unrated: Record<string, string> = {};
  for (const company of companies) {
    if (business.has(company.symbol)) throw new Error("Duplicate symbol " + company.symbol);
    business.set(company.symbol, businessFigures(company, today));
    const found = earningsGrowth(company, today);
    if (typeof found === "string") unrated[company.symbol] = found;
    else growth.set(company.symbol, found);
  }
  const earnings = gradeScores(scoresByPlace(growth, EARNINGS_WEIGHTS, EARNINGS_MISSING), ratingAmong);
  const letters = gradeScores(scoresByPlace(business, BUSINESS_WEIGHTS), fifth);
  const ranks = Object.fromEntries([...business.keys()].map((symbol) =>
    [symbol, { earnings: earnings.get(symbol) ?? null, business: letters.get(symbol) ?? null }]));
  const rows = Object.values(ranks);
  return { ranks, counts: countRated<"earnings" | "business", number | string>(rows, ["earnings", "business"]), unrated };
}

export type CompanyRatings = ReturnType<typeof companyRatings>;
