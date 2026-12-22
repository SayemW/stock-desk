// The company ratings of the stored companies, by their adjusted earnings where the formula says so.
import { allAdjusted } from "./adjusted.ts";
import { companyRatings } from "../shared/company-ratings.ts";
import { ADJUSTED } from "../shared/formulas.ts";
import type { AdjustedEarnings, AdjustedEps, Company } from "../shared/types.ts";

/** What the rating takes of it: a quarter without its year before can't be compared. */
const earnings = ({ quarters, growth }: AdjustedEps): AdjustedEarnings => ({
  quarters: quarters.flatMap(({ end, now, before }) => before === null ? [] : [{ end, now, before }]),
  growth: growth && { end: growth.end, now: growth.now, then: growth.then },
});

/** `asOf` is the day to rate for, today if undefined. */
export function companyGrades(companies: Iterable<Company>, asOf?: string, usesAdjusted = ADJUSTED) {
  if (!usesAdjusted) return companyRatings(companies, asOf, false);
  const all = allAdjusted();
  return companyRatings([...companies].map((company) => {
    const found = all.get(company.symbol);
    return found ? { ...company, adjusted: earnings(found) } : company;
  }), asOf, true);
}
