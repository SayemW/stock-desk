// The fourth quarter's official earnings per share as the company gave them. No report holds them: in SEC's data they
// only show as the year less its three other quarters, which is off by a cent or more, as each has a number of shares of its own.
import { daysBetween } from "./periods.ts";
import { epsChangeFrom } from "./series.ts";
import type { Pair } from "./release-eps.ts";
import type { Period } from "./types.ts";

/** What a results release says of a quarter and the one a year before, on today's shares. */
export interface Given { quarter: string; official: Pair }

/** A release may give a quarter's last day as the end of its month. */
const NEAR = 11, YEAR = 364.5;
/**
 * Further from the year less its other quarters than this, in dollars or as a part of it, the release and SEC's data
 * may not be of the same thing: a restated year, a business sold, or a split in only one of them. It is then taken
 * only if the quarter's profit agrees with it: for a company listed during the year, whose shares became many times
 * as many, the year less its other quarters says nothing (Navan: 2.87 for a loss of 0.29).
 */
const CENTS = 0.03, PART = 0.1;
/** How near to a figure the profit a share has to come, in dollars or as a part of it. */
const PROFIT_CENTS = 0.03, PROFIT_PART = 0.15;
/** Below this, a figure in whole cents says too little about the number of shares. */
const TELLING = 0.05;

export interface Other { end: string; workedOut: number; given: number; isTaken: boolean }

/** What the releases give for a quarter, the newest first, as with filed reports: that of a year later may have it corrected. */
function givenFor(end: string, releases: readonly Given[]): number[] {
  const own = releases.find((r) => r.official.now !== null && Math.abs(daysBetween(r.quarter, end)) <= NEAR);
  const later = releases.find((r) => r.official.before !== null && Math.abs(daysBetween(end, r.quarter) - YEAR) <= NEAR);
  return [later?.official.before, own?.official.now].filter((x) => x != null);
}

const profitOf = ({ common, sales, margin }: Period) => common ?? (sales === null || margin == null ? null : (sales * margin) / 100);

/** The profit of the quarter at `i` a share, with the shares of the nearest quarter that has a filed figure. */
function profitPerShare(quarters: readonly Period[], i: number): number | null {
  const profit = profitOf(quarters[i]!);
  if (profit === null) return null;
  for (const near of [quarters[i + 1], quarters[i - 1], quarters[i + 2]]) {
    if (!near || near.epsDerived || near.epsEstimated || near.eps === null || Math.abs(near.eps) < TELLING) continue;
    const shares = (profitOf(near) ?? 0) / near.eps;
    if (shares > 0) return profit / shares;
  }
  return null;
}

/** Whether the profit a share comes near to `given`, and nearer than to `workedOut`. */
function agrees(profit: number | null, given: number, workedOut: number): boolean {
  if (profit === null) return false;
  const off = Math.abs(profit - given);
  return off <= Math.max(PROFIT_CENTS, PROFIT_PART * Math.abs(given)) && off < Math.abs(profit - workedOut);
}

/** Each quarter that was only worked out and that a release gives otherwise. */
export function othersThanGiven(quarters: readonly Period[], releases: readonly Given[]): Other[] {
  return quarters.flatMap(({ end, eps, epsDerived, epsEstimated }, i) => {
    if (!epsDerived || epsEstimated || eps === null) return [];
    const all = givenFor(end, releases), isNear = (given: number) => Math.abs(given - eps) <= Math.max(CENTS, PART * Math.abs(eps)) + 1e-9;
    const profit = profitPerShare(quarters, i), taken = all.find(isNear) ?? all.find((given) => agrees(profit, given, eps)), given = taken ?? all[0];
    return given === undefined || Math.abs(given - eps) < 0.005 ? [] : [{ end, workedOut: eps, given, isTaken: taken !== undefined }];
  });
}

/** The quarters with the given figures in the place of those worked out, and the changes from a year before that rest on them. */
export function withGivenQuarters(quarters: readonly Period[], releases: readonly Given[]): Period[] {
  const taken = new Map(othersThanGiven(quarters, releases).filter((o) => o.isTaken).map((o) => [o.end, o.given]));
  if (!taken.size) return [...quarters];
  const put = quarters.map((q) => (taken.has(q.end) ? { ...q, eps: taken.get(q.end)! } : q));
  return put.map((q) => {
    const before = put.find((b) => Math.abs(daysBetween(b.end, q.end) - YEAR) <= 20);
    if (!before || (!taken.has(q.end) && !taken.has(before.end))) return q;
    const changed: Period = { ...q, ...epsChangeFrom(q.eps, before.eps) };
    if (before.eps === null || before.eps >= 0) delete changed.epsFromLoss;
    return changed;
  });
}
