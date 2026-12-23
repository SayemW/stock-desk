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
 * aren't of the same thing: a restated year, a business sold, or a split in only one of them.
 */
const CENTS = 0.03, PART = 0.1;

export interface Other { end: string; workedOut: number; given: number; isTaken: boolean }

/** A quarter's figure from its own release, else from the one a year later. */
function givenFor(end: string, releases: readonly Given[]): number | null {
  const own = releases.find((r) => r.official.now !== null && Math.abs(daysBetween(r.quarter, end)) <= NEAR);
  const later = releases.find((r) => r.official.before !== null && Math.abs(daysBetween(end, r.quarter) - YEAR) <= NEAR);
  return own?.official.now ?? later?.official.before ?? null;
}

/** Each quarter that was only worked out and that a release gives otherwise. */
export function othersThanGiven(quarters: readonly Period[], releases: readonly Given[]): Other[] {
  return quarters.flatMap(({ end, eps, epsDerived, epsEstimated }) => {
    const given = epsDerived && !epsEstimated && eps !== null ? givenFor(end, releases) : null;
    if (given === null || Math.abs(given - eps!) < 0.005) return [];
    return [{ end, workedOut: eps!, given, isTaken: Math.abs(given - eps!) <= Math.max(CENTS, PART * Math.abs(eps!)) + 1e-9 }];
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
