// When a company last announced its results, and whether SEC's data has that quarter's figures yet.
import { daysBetween } from "./periods.ts";
import type { Period } from "./types.ts";

/** Later than this after a quarter's end, an announcement is about the quarter after it. */
const NEXT = 90;

export interface Results {
  /** The day the announcement (8-K item 2.02) was filed. */
  day: string;
  /** False while the quarter it was about has no earnings or sales in SEC's data. */
  filed: boolean;
}

/** `announced` is the company's latest announcement, which often comes days before the quarterly report. */
export function latestResults(quarters: readonly Period[], announced?: string | null): Results | null {
  const last = quarters.at(-1);
  if (!last) return announced ? { day: announced, filed: false } : null;
  if (announced && daysBetween(last.end, announced) > NEXT) return { day: announced, filed: false };
  // A later announcement about the same quarter, such as a correction, isn't new results.
  const day = last.announced ?? (announced && announced > last.end ? announced : null);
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

/** How many days back from the latest session still count as just reported. */
const RECENT = 7;

/** Also true of a day after the latest session: results can be out before the prices are. */
export function justOut(day: string, asOf: string): boolean {
  return daysBetween(day, asOf) <= RECENT;
}
