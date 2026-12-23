// When a company last announced its results, and whether SEC's data has that quarter's figures yet.
import { RESULTS_TIME } from "./as-of.ts";
import { daysAfter, daysBetween, hasFigures } from "./periods.ts";
import type { Period, ShownPeriod } from "./types.ts";

/** Later than this after a quarter's end, an announcement is about the quarter after it. */
const NEXT = 90;

export interface Results {
  /** The day the announcement (8-K item 2.02) was filed. */
  day: string;
  /** False while the quarter it was about has no earnings or sales in SEC's data. */
  filed: boolean;
}

/** From a quarter's end to the end of the next, in days. */
const QUARTER = 91;

const isSoon = ({ end, announced }: Period) => daysBetween(end, announced!) < RESULTS_TIME;

/**
 * Whether an announcement `since` days after the last stored quarter's end is a first estimate, or
 * deliveries as Tesla's, for the quarter after it: it came within days of that one's end, and the
 * company's results usually don't. Delta's and Oracle's do.
 */
function isFirstEstimate(quarters: readonly Period[], since: number): boolean {
  const known = quarters.filter((q) => q.announced).slice(-4);
  return since < QUARTER + RESULTS_TIME && known.length > 0 && known.filter(isSoon).length * 2 < known.length;
}

/** `announced` is the company's latest announcement, which often comes days before the quarterly report. */
export function latestResults(quarters: readonly Period[], announced?: string | null): Results | null {
  const last = quarters.at(-1);
  if (!last) return announced ? { day: announced, filed: false } : null;
  const since = announced ? daysBetween(last.end, announced) : 0;
  if (announced && since > NEXT && !isFirstEstimate(quarters, since)) return { day: announced, filed: false };
  // A later announcement about the same quarter, such as a correction, isn't new results.
  const day = last.announced ?? (announced && announced > last.end && since <= NEXT ? announced : null);
  return day ? { day, filed: last.eps !== null || last.sales !== null } : null;
}

/** Percent from the last close before `day` to the latest one; null until there is a session on or after it. */
export function moveSince(time: readonly string[], close: ArrayLike<number>, day: string): number | null {
  const at = time.findIndex((t) => t >= day);
  return at > 0 && close[at - 1]! > 0 ? (close[time.length - 1]! / close[at - 1]! - 1) * 100 : null;
}

/** The measures of the latest results. */
export const resultsValues = (results: Results | null, { time, close }: { time: readonly string[]; close: ArrayLike<number> }) => ({
  reported: results?.day ?? null,
  resultsFiled: results?.filed ?? null,
  sinceResults: results && moveSince(time, close, results.day),
});

/** 52 weeks, so that it falls on the same weekday. */
const YEAR = 364;
/** How long after its expected day a company that hasn't reported is still waited for. */
const LATE = 7;
/** How far ahead the report of expected results looks. */
const AHEAD = 14;

/** A quarter's end can be this many days off its usual one and still be the same quarter. */
const SAME = 20;

/** The end of the last quarter with results. They can be out before SEC's data has the quarter, or be only a first estimate, soon after its end. */
function lastEnd({ end }: Period, { day, filed }: Results): string {
  const since = daysBetween(end, day);
  if (since < RESULTS_TIME && !filed) return daysAfter(end, -QUARTER);
  return since >= QUARTER + RESULTS_TIME ? daysAfter(end, QUARTER) : end;
}

/**
 * When the next results should come: the day the same quarter's came a year ago, on the same weekday.
 * Companies set the real day themselves. Null where last year's isn't known, was only that of a first
 * estimate or of deliveries, as Tesla's are, or has passed by a week.
 */
export function expectedResults(quarters: readonly Period[], latest: Results | null, today: string): string | null {
  const last = quarters.at(-1);
  if (!latest || !last) return null;
  const yearAgo = daysAfter(lastEnd(last, latest), QUARTER - YEAR);
  const then = quarters.find(({ end }) => Math.abs(daysBetween(end, yearAgo)) <= SAME);
  if (!then?.announced || daysBetween(then.end, then.announced) < RESULTS_TIME) return null;
  const day = daysAfter(then.announced, YEAR);
  return daysBetween(day, today) <= LATE ? day : null;
}

/**
 * With the quarter whose results came on `day` and aren't in SEC's data yet, as `latestResults` found: the last
 * one, where it has no figures, or the one after it. Further on it would be a guess which quarter it was, so then
 * none; and none half a year later, by `asOf`, as nothing follows any more.
 */
export function withAwaited(quarters: readonly Period[], day: string | null, asOf: string): readonly ShownPeriod[] {
  const last = quarters.at(-1);
  if (!day || !last || daysBetween(day, asOf) > 2 * QUARTER) return quarters;
  const since = daysBetween(last.end, day);
  if (since <= NEXT) return hasFigures(last) || since < 0 ? quarters : [...quarters.slice(0, -1), { ...last, announced: day, awaited: true }];
  if (since > 2 * QUARTER) return quarters;
  // The day of a year before is nearer than one counted on from the last, which can fall into another month.
  const about = daysAfter(last.end, QUARTER - 2), then = quarters.find(({ end }) => Math.abs(daysBetween(end, about) - YEAR) <= SAME);
  const none = { eps: null, sales: null, epsChange: null, salesChange: null, epsDerived: false, salesDerived: false };
  return [...quarters, { ...none, start: daysAfter(last.end, 1), end: then ? daysAfter(then.end, YEAR) : about, announced: day, awaited: true }];
}

export const isComing = (day: string, asOf: string) => daysBetween(asOf, day) <= AHEAD;

/** How many days back from the latest session still count as just reported. */
const RECENT = 7;

/** Also true of a day after the latest session: results can be out before the prices are. */
export function justOut(day: string, asOf: string): boolean {
  return daysBetween(day, asOf) <= RECENT;
}
