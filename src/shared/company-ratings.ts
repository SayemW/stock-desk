// Rates companies against each other on their earnings and on their business.
import { adjustedParts, earningsGrowth, type Growth } from "./earnings-rating.ts";
import { ADJUSTED, BUSINESS_WEIGHTS, EARNINGS_MISSING, EARNINGS_WEIGHTS, fifth, ratingAmong } from "./formulas.ts";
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

/** A company's two ratings, and the figures behind the first that are from its adjusted earnings, if any are. */
export interface CompanyRank {
  earnings: number | null;
  business: string | null;
  adjusted?: (keyof Growth)[];
}

/** What a blank-check company earns is interest on the cash it holds until it buys a business: that says as little as its strength, and nobody is placed against it. */
const BLANK_CHECK = "it's a blank-check company, which earns only interest on its cash";
const NO_BUSINESS: ReturnType<typeof businessFigures> = { roe: null, roe5: null, margin: null, salesQuarters: null, salesYear: null, sales3: null, sales5: null };

export function companyRatings(companies: Iterable<Company>, asOf = new Date().toISOString().slice(0, 10), usesAdjusted = ADJUSTED, blankChecks: ReadonlySet<string> = new Set()) {
  const today = Date.parse(asOf);
  const growth = new Map<string, Growth>();
  const business = new Map<string, ReturnType<typeof businessFigures>>();
  const unrated: Record<string, string> = {};
  const adjusted = new Map<string, (keyof Growth)[]>();
  for (const company of companies) {
    if (business.has(company.symbol)) throw new Error("Duplicate symbol " + company.symbol);
    const isBlank = blankChecks.has(company.symbol);
    business.set(company.symbol, isBlank ? NO_BUSINESS : businessFigures(company, today));
    const found = isBlank ? BLANK_CHECK : earningsGrowth(company, today, usesAdjusted);
    if (typeof found === "string") {
      unrated[company.symbol] = found;
      continue;
    }
    growth.set(company.symbol, found);
    const parts = adjustedParts(company, usesAdjusted);
    if (parts.length) adjusted.set(company.symbol, parts);
  }
  const earnings = gradeScores(scoresByPlace(growth, EARNINGS_WEIGHTS, EARNINGS_MISSING), ratingAmong);
  const letters = gradeScores(scoresByPlace(business, BUSINESS_WEIGHTS), fifth);
  const ranks: Record<string, CompanyRank> = Object.fromEntries([...business.keys()].map((symbol) => {
    const parts = adjusted.get(symbol);
    return [symbol, { earnings: earnings.get(symbol) ?? null, business: letters.get(symbol) ?? null, ...(parts && { adjusted: parts }) }];
  }));
  const rows = Object.values(ranks);
  return { ranks, counts: countRated<"earnings" | "business", number | string>(rows, ["earnings", "business"]), unrated };
}

export type CompanyRatings = ReturnType<typeof companyRatings>;
