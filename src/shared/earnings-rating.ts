// What the earnings rating is worked out from: how fast, and how lastingly, a company's EPS has grown.
import { EARNINGS_WEIGHTS } from "./formulas.ts";
import { unsteadiness } from "./measures.ts";
import { daysBetween, growthOver, isRecent, type Grown } from "./periods.ts";
import type { Period } from "./types.ts";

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

/** A company's growth figures, or why it can't be rated. */
export function earningsGrowth(company: Grown, today: number): Growth | string {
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
  };
  if (Object.values(growth).every((g) => g === null)) return "there are no earlier earnings to compare with";
  return { ...growth, steady: strays === null ? null : -strays };
}
