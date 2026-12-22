// When a company last announced its results, and whether SEC's data has that quarter's figures yet.
import { RESULTS_TIME } from "./as-of.ts";
import { daysAfter, daysBetween } from "./periods.ts";
import type { Period } from "./types.ts";

/** Later than this after a quarter's end, an announcement is about the quarter after it. */
const NEXT = 90;

export interface Results {
  /** The day the announcement (8-K item 2.02) was filed. */
  day: string;
  /** False while the quarter it was about has no earnings or sales in SEC's data. */
  filed: boolean;
}

/** From a quarter's end to the end of the next, in days: at least, and usually. */
const QUARTER = { least: 80, usual: 91 };

const isSoon = ({ end, announced }: Period) => daysBetween(end, announced!) < RESULTS_TIME;

/**
 * Whether an announcement `since` days after the last stored quarter's end is a first estimate, or
 * deliveries as Tesla's, for the quarter after it: it came within days of that one's end, and the
 * company's results usually don't. Delta's and Oracle's do.
 */
function isFirstEstimate(quarters: readonly Period[], since: number): boolean {
  const known = quarters.filter((q) => q.announced).slice(-4);
  return since < QUARTER.usual + RESULTS_TIME && known.length > 0 && known.filter(isSoon).length * 2 < known.length;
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
/** The next results come this many days after the last ones: sooner is the same quarter, later leaves one out. */
const APART = { least: 45, most: 140 };
/** How long after its expected day a company that hasn't reported is still waited for. */
const LATE = 7;
/** How far ahead the report of expected results looks. */
const AHEAD = 14;

/** Days of results, without first estimates and the like that come right after a quarter's end, such as Tesla's deliveries. */
const properDays = (quarters: readonly Period[]) =>
  quarters.flatMap(({ end, announced }) => (announced && daysBetween(end, announced) >= RESULTS_TIME ? [announced] : []));

/** The day of the last results; `latest` can be a first estimate for the quarter after the last one stored. */
function lastDay(quarters: readonly Period[], proper: readonly string[], latest: Results): string | undefined {
  const since = daysBetween(quarters.at(-1)!.end, latest.day);
  const isEstimate = since < RESULTS_TIME || (since >= QUARTER.least && since < QUARTER.usual + RESULTS_TIME);
  return isEstimate ? proper.at(-1) : latest.day;
}

/**
 * When the next results should come: the day the same quarter's came a year ago, on the same weekday.
 * Companies set the real day themselves. Null where last year's isn't known or has passed by a week.
 */
export function expectedResults(quarters: readonly Period[], latest: Results | null, today: string): string | null {
  if (!latest || !quarters.length) return null;
  const proper = properDays(quarters), last = lastDay(quarters, proper, latest);
  if (!last) return null;
  return proper.map((day) => daysAfter(day, YEAR)).sort().find((day) => {
    const since = daysBetween(last, day);
    return since >= APART.least && since <= APART.most && daysBetween(day, today) <= LATE;
  }) ?? null;
}

export const isComing = (day: string, asOf: string) => daysBetween(asOf, day) <= AHEAD;

/** How many days back from the latest session still count as just reported. */
const RECENT = 7;

/** Also true of a day after the latest session: results can be out before the prices are. */
export function justOut(day: string, asOf: string): boolean {
  return daysBetween(day, asOf) <= RECENT;
}
