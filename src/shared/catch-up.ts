// What a stock's stored days lack, by the calendar: how the app at home catches up after days off.
import { sessionBefore } from "./calendar.ts";
import { isSame } from "./yahoo-chart.ts";
import type { SparkDay } from "./spark.ts";
import type { Bar } from "./types.ts";
import { hasVolume } from "./volume.ts";

/** Sessions that the answer for a month surely reaches. */
export const MONTH = 18;

/**
 * "day": all but the latest session is there, which 20 stocks get in one request. "month": days are missing or not
 * whole among the last ones. "all": they lie further back, or nothing is there to add to.
 */
export type Need = "day" | "month" | "all";

/** The last sessions up to `due`, oldest first. */
export function lastSessions(due: string, count = MONTH): string[] {
  const days = [due];
  while (days.length < count) days.unshift(sessionBefore(days[0]!));
  return days;
}

/** Open, high, low, close and volume are known, and the day was over. */
export const isWhole = (bar: Bar): boolean => !bar.partial && bar.open > 0 && hasVolume(bar);

/** What a stock whose days are `bars` needs so that it is whole up to the last of `sessions`; null for nothing. */
export function needOf(bars: readonly Bar[], sessions: readonly string[]): Need | null {
  const due = sessions.at(-1)!, had = new Map(bars.slice(-sessions.length - 1).map((b) => [b.time, b]));
  const last = bars.findLast((b) => !b.partial && b.time <= due);
  if (!last || last.time < sessions[0]!) return "all";
  // Before its first day of trading nothing is missing.
  const lacking = sessions.filter((day) => day > bars[0]!.time && !(had.has(day) && !had.get(day)!.partial));
  if (lacking.length === 1 && lacking[0] === due) return "day";
  if (lacking.length) return "month";
  // The latest day comes from the short form without its open, and is made whole in its turn.
  return sessions.some((day) => day !== due && had.has(day) && !hasVolume(had.get(day)!)) ? "month" : null;
}

/**
 * `bars` with the session `due` from the short form; null where that can't be right and the stock has to be fetched
 * whole. The close it names for the day before has to be the stored one: after a split or a correction it isn't.
 * Its open isn't in there, and 0 says so, as it does for a volume.
 */
export function withShortDay(bars: readonly Bar[], due: string, day: string, short: SparkDay): Bar[] | null {
  const stored = bars.filter((b) => b.time < due), last = stored.at(-1), { price, high, low, volume, previousClose } = short;
  if (day !== due || last?.time !== sessionBefore(due) || !previousClose || !isSame(previousClose, last.close)) return null;
  if (!high || !low || volume === null) return null;
  const bar = { time: due, open: 0, high: Math.max(high, price), low: Math.min(low, price), close: price, volume };
  return hasVolume(bar) ? [...stored, bar] : null;
}

/** Each stock is fetched whole once in so many sessions, whatever the days between looked like. */
const ROUND = 20;

/** The stocks whose turn it is: of all, those longest not fetched whole. `whole` has the day of each one's last time. */
export function onTurn(symbols: readonly string[], whole: ReadonlyMap<string, string>, due: string): string[] {
  const of = (symbol: string) => whole.get(symbol) ?? "";
  // Those of today count, so that a second look on the same day doesn't take the next twentieth.
  const today = symbols.filter((s) => of(s) >= due).length, most = Math.ceil(symbols.length / ROUND);
  return symbols.filter((s) => of(s) < due).sort((a, b) => of(a).localeCompare(of(b)) || a.localeCompare(b)).slice(0, Math.max(0, most - today));
}
