// Every rating that needs all stocks, worked out from what's stored.
import { allBars } from "./bulk.ts";
import { companyShares } from "./company-shares.ts";
import { allCompanies } from "./companies.ts";
import { buildGroups, currentGroups } from "./groups.ts";
import { combine, type Grades } from "../shared/combined.ts";
import { companyRatings } from "../shared/company-ratings.ts";
import { ratingReport, type RatingReport } from "../shared/strength.ts";
import type { Bar } from "../shared/types.ts";

export interface Rankings {
  prices: NonNullable<RatingReport>;
  grades: Grades;
}

/** `index` ends on the day to rank for. Null without that day's prices. */
export async function rankAll(symbols: string[], index: Bar[]): Promise<Rankings | null> {
  const prices = ratingReport(allBars(symbols), index, await companyShares());
  if (!prices) return null;
  const grades: Grades = companyRatings(allCompanies(symbols), prices.date);
  await buildGroups(symbols, index);
  grades.strength = combine(currentGroups(), prices, grades);
  return { prices, grades };
}
