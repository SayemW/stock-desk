// Every rating that needs all stocks, worked out from what's stored.
import { allBars } from "./bulk.ts";
import { listed } from "./company-shares.ts";
import { allCompanies } from "./companies.ts";
import { buildGroups, currentGroups } from "./groups.ts";
import { combine, priceParts, type Grades } from "../shared/combined.ts";
import { companyRatings } from "../shared/company-ratings.ts";
import { strengthBuilder, type RatingReport } from "../shared/strength.ts";
import type { Bar } from "../shared/types.ts";

export interface Rankings {
  prices: NonNullable<RatingReport>;
  grades: Grades;
}

/** `index` ends on the day to rank for. Null without that day's prices. */
export async function rankAll(symbols: string[], index: Bar[]): Promise<Rankings | null> {
  const companies = [...allCompanies(symbols)];
  const strength = strengthBuilder(index, await listed(companies)), others = priceParts();
  for (const [symbol, bars] of allBars(symbols)) {
    strength.add(symbol, bars);
    others.add(symbol, bars);
  }
  const prices = strength.finish();
  if (!prices) return null;
  const grades: Grades = companyRatings(companies, prices.date);
  await buildGroups(symbols, index);
  grades.strength = combine(currentGroups(), prices, grades, others.parts);
  return { prices, grades };
}
