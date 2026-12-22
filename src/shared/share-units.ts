// Puts right share counts that were filed in thousands or millions, or multiplied by them.
import { median } from "./split-repair.ts";
import type { Company } from "./types.ts";

const UNITS = [1e3, 1e6, 1e-3, 1e-6];
/** How far a count may be from the number it's compared with, once the unit is taken out. */
const NEAR = 0.35;
/** So many periods have to say how many shares there are. */
const ENOUGH = 3;
/** Below a cent or two the rounding of EPS says little about the number of shares. */
const LEAST_EPS = 0.05;
/** A smaller number comes from splits that the EPS filed before them doesn't show, not from the unit. */
const LEAST_SHARES = 1e6;

/** The number of shares the profits were shared among, by the earnings per share; null if they can't tell. */
function sharesByProfit({ quarters, years }: Pick<Company, "quarters" | "years">): number | null {
  const each = [...quarters, ...years].flatMap(({ eps, epsEstimated, sales, margin }) => {
    if (!eps || epsEstimated || Math.abs(eps) < LEAST_EPS || !sales || !margin) return [];
    const shares = (sales * margin) / 100 / eps;
    return shares > 0 ? [shares] : [];
  });
  const middle = each.length >= ENOUGH ? median(each) : null;
  return middle !== null && middle >= LEAST_SHARES ? middle : null;
}

/** The company with every count in single shares. A count that is off in any other way stays as it was filed. */
export function inSingleShares(company: Company): Company {
  const { counts, shares } = company;
  if (!shares && !counts?.length) return company;
  const expected = sharesByProfit(company);
  if (expected === null) return company;
  const single = (count: number) => {
    const unit = UNITS.find((u) => Math.abs(count / u / expected - 1) < NEAR);
    return unit ? Math.round(count / unit) : count;
  };
  return { ...company, shares: shares && single(shares), counts: counts?.map((c) => ({ ...c, shares: single(c.shares) })) };
}
