// The fourth quarter's official earnings per share as the company gave them. No report holds them: in SEC's data they
// only show as the year less its three other quarters, which is off by a cent or more, as each has a number of shares of its own.
import { daysBetween, onSameShares } from "./periods.ts";
import { isSame } from "./release-year.ts";
import { epsChangeFrom } from "./series.ts";
import { earnedIn, NEAR } from "./shown-eps.ts";
import type { Period, Trailing } from "./types.ts";

/** What a results release says of a quarter and, in the same row, of the fiscal year that ends with it, on today's shares. */
export interface Given { end: string; eps: number; year: number | null }

/**
 * Further from the year less its other quarters than this, in dollars or as a part of it, the reader may have it wrong, as
 * where it lost the minus of a loss. It is then taken only if the quarter's profit agrees with it: for a company listed
 * during the year, whose shares became many times as many, the year less its other quarters says nothing.
 */
const CENTS = 0.03, PART = 0.1;
/** How near to a figure the profit a share has to come, in dollars or as a part of it. */
const PROFIT_CENTS = 0.03, PROFIT_PART = 0.15;
/** Below this, a figure in whole cents says too little about the number of shares. */
const TELLING = 0.05;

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

/** The fiscal year that ends with a quarter. */
const yearAt = (years: readonly Period[], end: string) => years.find((y) => Math.abs(daysBetween(y.end, end)) <= NEAR);

/** Whether a quarter was only worked out, from filed figures. */
export const isWorkedOut = (q: Period) => q.epsDerived && !q.epsEstimated && !q.epsWorkedOut && q.eps !== null;

/**
 * By their last day, the figures to take for quarters that were only worked out: where the release's year is the one that
 * was filed, and the figure is near ours or the quarter's profit agrees with it. Of several releases the first in `given` counts.
 */
export function takenFrom(given: readonly Given[], quarters: readonly Period[], years: readonly Period[]): Map<string, number> {
  return new Map(quarters.flatMap((q, i) => {
    if (!isWorkedOut(q)) return [];
    const { end } = q, ours = q.eps!, all = given.filter((g) => g.end === end && isSame(g.year, yearAt(years, end)?.eps)), profit = profitPerShare(quarters, i);
    const found = all.find(({ eps }) => Math.abs(eps - ours) <= Math.max(CENTS, PART * Math.abs(ours)) + 1e-9) ?? all.find(({ eps }) => agrees(profit, eps, ours));
    return found ? [[end, found.eps] as const] : [];
  }));
}

/** The quarters with those figures in their place, and the changes from a year before that rest on them. */
export function withTaken(quarters: readonly Period[], taken: ReadonlyMap<string, number>): Period[] {
  if (!taken.size) return [...quarters];
  const put = quarters.map((q): Period => (taken.has(q.end) ? { ...q, eps: taken.get(q.end)!, epsDerived: false, epsGiven: true } : q));
  return put.map((q) => {
    const before = put.find((b) => Math.abs(daysBetween(b.end, q.end) - 365) <= 20);
    if (!before || (!taken.has(q.end) && !taken.has(before.end)) || !onSameShares(before, q)) return q;
    const now: Period = { ...q, ...epsChangeFrom(q.eps, before.eps) };
    if (before.eps === null || before.eps >= 0) delete now.epsFromLoss;
    return now;
  });
}

/** Four quarters' sums as they are with the figures in `put`, in place of those in `before`. */
export function sumsWith(sums: Trailing | null, before: readonly Period[], put: readonly Period[], years: readonly Period[]): Trailing | null {
  if (!sums) return null;
  const known = (list: readonly Period[]) => list.filter((q) => q.eps !== null), old = known(before), now = known(put);
  const sum = (was: number, end: string, away: number) => {
    const last = now.findIndex((q) => Math.abs(daysBetween(q.end, end) - away) <= 25), of = (list: readonly Period[]) => list.slice(Math.max(0, last - 3), last + 1);
    const four = of(now), were = of(old);
    if (last < 0 || four.every((q, i) => q.eps === were[i]!.eps)) return was;
    // The first ones of four may be from before all that is known here.
    return now[last]!.epsGiven ? earnedIn(four, years) : was + four.reduce((all, q, i) => all + q.eps! - were[i]!.eps!, 0);
  };
  return { ...sums, now: sum(sums.now, sums.end, 0), then: sum(sums.then, sums.end, sums.years * 365.25) };
}

/** Figures read anew from SEC's data, with the fourth quarters that the stored ones have from releases. */
export function asStored<T extends { quarters: Period[] }>(figures: T, stored: { quarters: readonly Period[] }): T {
  const taken = new Map(stored.quarters.flatMap((q) => (q.epsGiven && q.eps !== null ? [[q.end, q.eps] as const] : [])));
  return { ...figures, quarters: withTaken(figures.quarters, new Map([...taken].filter(([end]) => figures.quarters.some((q) => q.end === end && isWorkedOut(q))))) };
}
