// When a company last announced its results, and whether SEC's data has that quarter's figures yet.
import type { Period } from "./types.ts";

const DAY = 86_400_000;
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;

/** Later than this after a quarter's end, an announcement is about the quarter after it. */
const NEXT = 90;

export interface Results {
  /** The day the announcement (8-K item 2.02) was filed. */
  day: string;
  /** False while the quarter it was about has no earnings or sales in SEC's data. */
  filed: boolean;
}

/** `announced` is the company's latest announcement, which often comes days before the quarterly report. */
export function latestResults(quarters: readonly Period[], announced: string | null): Results | null {
  const last = quarters.at(-1);
  if (!last) return announced ? { day: announced, filed: false } : null;
  if (announced && days(last.end, announced) > NEXT) return { day: announced, filed: false };
  // A later announcement about the same quarter, such as a correction, isn't new results.
  const day = last.announced ?? (announced && announced > last.end ? announced : null);
  return day ? { day, filed: last.eps !== null || last.sales !== null } : null;
}

/** Percent from the last close before `day` to the latest one; null until there is a session on or after it. */
export function moveSince(time: readonly string[], close: ArrayLike<number>, day: string): number | null {
  const at = time.findIndex((t) => t >= day);
  return at > 0 && close[at - 1]! > 0 ? (close[time.length - 1]! / close[at - 1]! - 1) * 100 : null;
}

/** How many days back from the latest session still count as just reported. */
export const RECENT = 7;

export function isRecent(day: string, asOf: string): boolean {
  return days(day, asOf) <= RECENT;
}
