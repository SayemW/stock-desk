// What the earnings rating is worked out from: how fast, and how lastingly, a company's EPS has grown.
import { ADJUSTED, believable, EARNINGS_WEIGHTS, unsteadinessOf, yearlyRate } from "./formulas.ts";
import { fourQuarterTotals } from "./measures.ts";
import { daysBetween, growthOver, isRecent, type Grown } from "./periods.ts";
import { NEAR } from "./shown-eps.ts";
import type { AdjustedEarnings, Company, Period } from "./types.ts";

/** A period that has earnings. */
type Reported = Period & { eps: number };

/** Each is better the higher it is, `profit` being 1 or 0; null where the filings don't give it. */
export type Growth = Record<keyof typeof EARNINGS_WEIGHTS, number | null>;

const reported = (list: readonly Period[]) => list.filter((p): p is Reported => p.eps !== null);

/** The period ending about `ago` days before `end`. */
function earlier(list: readonly Reported[], end: string, ago: number, leeway: number) {
  return list.find((p) => Math.abs(daysBetween(p.end, end) - ago) <= leeway);
}

/** The change from a year before as a share of its size, so that it is defined after a loss too. */
function changeOverYear(quarters: readonly Reported[], now: Reported | undefined): number | null {
  if (!now) return null;
  const then = earlier(quarters, now.end, 365, 20);
  return then?.eps ? (now.eps - then.eps) / Math.abs(then.eps) : null;
}

/** The growth figures that a company's adjusted earnings give, for the same quarters as the official ones. */
function adjustedGrowth({ quarters, growth }: AdjustedEarnings, last: string): Partial<Growth> {
  const change = (ago: number, leeway: number) => {
    const found = quarters.find((q) => Math.abs(daysBetween(q.end, last) - ago) <= leeway);
    return found?.before ? { is: (found.now - found.before) / Math.abs(found.before) } : null;
  };
  const latest = change(0, NEAR), before = change(91, 25), earlier = change(182, 25);
  // As the page shows it: growth up to another quarter than the newest one gives way to the official figure.
  const isSame = growth && Math.abs(daysBetween(growth.end, last)) <= NEAR;
  return {
    ...(latest && { latest: latest.is }),
    ...(before && { before: before.is }),
    ...(earlier && { earlier: earlier.is }),
    ...(isSame && { years3: growth.then > 0 ? believable(yearlyRate(growth.then, growth.now, 3)) : null, profit: Number(growth.now > 0) }),
  };
}

/** The figures of a company's growth that are from its adjusted earnings; empty where all are official. */
export function adjustedParts(company: Rated, isUsed = ADJUSTED): (keyof Growth)[] {
  const last = reported(company.quarters).at(-1);
  return isUsed && company.adjusted && last ? (Object.keys(adjustedGrowth(company.adjusted, last.end)) as (keyof Growth)[]) : [];
}

type Rated = Grown & Pick<Company, "adjusted">;

/** A company's growth figures, or why it can't be rated. `isUsed` says whether adjusted earnings go before official ones. */
export function earningsGrowth(company: Rated, today: number, isUsed = ADJUSTED): Growth | string {
  const quarters = reported(company.quarters);
  const last = quarters.at(-1);
  if (!last) return reported(company.years).length ? "it files earnings per share only by the year" : "no earnings per share for it in SEC's data";
  if (!isRecent(last.end, today, 200)) return "its latest quarter with earnings per share is over 200 days old";

  const totals = fourQuarterTotals(company.quarters), strays = unsteadinessOf(totals), total = totals.at(-1);
  const growth = {
    latest: changeOverYear(quarters, last),
    before: changeOverYear(quarters, earlier(quarters, last.end, 91, 25)),
    earlier: changeOverYear(quarters, earlier(quarters, last.end, 182, 25)),
    years3: believable(growthOver(company, "eps", 3, today)),
    years5: growthOver(company, "eps", 5, today),
    ...(isUsed && company.adjusted && adjustedGrowth(company.adjusted, last.end)),
  };
  if (Object.values(growth).every((g) => g === null)) return "there are no earlier earnings to compare with";
  return { profit: total === undefined ? null : Number(total > 0), ...growth, steady: strays === null ? null : -strays };
}
