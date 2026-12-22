// What the earnings rating is worked out from: how fast, and how lastingly, a company's EPS has grown.
import { ADJUSTED, EARNINGS_WEIGHTS, yearlyRate } from "./formulas.ts";
import { unsteadiness } from "./measures.ts";
import { daysBetween, growthOver, isRecent, type Grown } from "./periods.ts";
import type { AdjustedEarnings, Company, Period } from "./types.ts";

/** A period that has earnings. */
type Reported = Period & { eps: number };

/** Each is better the higher it is; null where the filings don't give it. */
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
function adjustedGrowth({ quarters, growth }: AdjustedEarnings, last: string, today: number): Partial<Growth> {
  const change = (ago: number, leeway: number) => {
    const found = quarters.find((q) => Math.abs(daysBetween(q.end, last) - ago) <= leeway);
    return found?.before ? { is: (found.now - found.before) / Math.abs(found.before) } : null;
  };
  // A release may give a quarter's last day as the end of its month.
  const latest = change(0, 10), before = change(91, 25), earlier = change(182, 25);
  // The three years' growth isn't tied to `last`: where the newest release is missing, that of a quarter before is meant to count.
  return {
    ...(latest && { latest: latest.is }),
    ...(before && { before: before.is }),
    ...(earlier && { earlier: earlier.is }),
    ...(growth && isRecent(growth.end, today, 200) && { years3: growth.then > 0 ? yearlyRate(growth.then, growth.now, 3) : null }),
  };
}

/** The figures of a company's growth that are from its adjusted earnings; empty where all are official. */
export function adjustedParts(company: Rated, today: number, isUsed = ADJUSTED): (keyof Growth)[] {
  const last = reported(company.quarters).at(-1);
  return isUsed && company.adjusted && last ? (Object.keys(adjustedGrowth(company.adjusted, last.end, today)) as (keyof Growth)[]) : [];
}

type Rated = Grown & Pick<Company, "adjusted">;

/** A company's growth figures, or why it can't be rated. `isUsed` says whether adjusted earnings go before official ones. */
export function earningsGrowth(company: Rated, today: number, isUsed = ADJUSTED): Growth | string {
  const quarters = reported(company.quarters);
  const last = quarters.at(-1);
  if (!last) return reported(company.years).length ? "it files earnings per share only by the year" : "no earnings per share for it in SEC's data";
  if (!isRecent(last.end, today, 200)) return "its latest quarter with earnings per share is over 200 days old";

  const strays = unsteadiness(company.quarters);
  const growth = {
    latest: changeOverYear(quarters, last),
    before: changeOverYear(quarters, earlier(quarters, last.end, 91, 25)),
    earlier: changeOverYear(quarters, earlier(quarters, last.end, 182, 25)),
    years3: growthOver(company, "eps", 3, today),
    years5: growthOver(company, "eps", 5, today),
    ...(isUsed && company.adjusted && adjustedGrowth(company.adjusted, last.end, today)),
  };
  if (Object.values(growth).every((g) => g === null)) return "there are no earlier earnings to compare with";
  return { ...growth, steady: strays === null ? null : -strays };
}
