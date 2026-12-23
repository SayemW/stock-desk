// When an evening's data was there, on the last evenings: for the top bar's "around 2:30 PM".
import { closedAt, lastClosedSession } from "../shared/calendar.ts";
import type { DataTimes } from "../shared/types.ts";
import { db } from "./db.ts";

db.exec("CREATE TABLE IF NOT EXISTS evenings (kind TEXT, day TEXT, minutes INTEGER NOT NULL, PRIMARY KEY (kind, day))");

/** So many evenings count. */
const EVENINGS = 5;
/** Prices are final an hour and a quarter after the close; an app started later than that shows nothing of the pace. */
const FINAL = 75 * 60_000;
/** Ready later than that, something was in the way. */
const MOST = 6 * 60;

const note = (kind: keyof DataTimes, day: string, at: number) => {
  const minutes = Math.round((at - closedAt(day)) / 60_000);
  if (minutes > 0 && minutes <= MOST) db.prepare("INSERT OR IGNORE INTO evenings VALUES (?, ?, ?)").run(kind, day, minutes);
};

/** Our own ratings of `day` are worked out. Counts only where the app has been running since the prices were due. */
export function noteRatings(day: string, now = Date.now(), started = now - process.uptime() * 1000): void {
  if (day === lastClosedSession(now) && started <= closedAt(day) + FINAL) note("ratings", day, now);
}

/** The published company figures of `day` are from this moment on. */
export const noteFigures = (day: string, built: string): void => note("figures", day, Date.parse(built));

/** The middle one of the last evenings; null while there are none. */
function middle(kind: keyof DataTimes): number | null {
  const all = db.prepare("SELECT minutes FROM evenings WHERE kind = ? ORDER BY day DESC LIMIT ?").all(kind, EVENINGS).map((r) => Number(r.minutes)).sort((a, b) => a - b);
  return all[Math.floor(all.length / 2)] ?? null;
}

export const dataTimes = (): DataTimes => ({ ratings: middle("ratings"), figures: middle("figures") });
