// When an evening's data was there, on the last evenings: for the top bar's "New ratings around 2:30 PM".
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

/** That day's data is in use here from now on. Counts only for the latest session, and where the app has been running since its prices were due. */
export function noteReady(kind: keyof DataTimes, day: string, now = Date.now(), started = now - process.uptime() * 1000): void {
  const minutes = Math.round((now - closedAt(day)) / 60_000);
  if (day !== lastClosedSession(now) || started > closedAt(day) + FINAL || minutes > MOST) return;
  db.prepare("INSERT OR IGNORE INTO evenings VALUES (?, ?, ?)").run(kind, day, minutes);
}

/** The middle one of the last evenings; null while there are none. */
function middle(kind: keyof DataTimes): number | null {
  const all = db.prepare("SELECT minutes FROM evenings WHERE kind = ? ORDER BY day DESC LIMIT ?").all(kind, EVENINGS).map((r) => Number(r.minutes)).sort((a, b) => a - b);
  return all[Math.floor(all.length / 2)] ?? null;
}

export const dataTimes = (): DataTimes => ({ ratings: middle("ratings"), figures: middle("figures") });

/** In place of what was measured here, as where the night's files are made: that machine is a new one each time. */
export function setTimes(day: string, { ratings, figures }: DataTimes): void {
  db.exec("DELETE FROM evenings");
  for (const [kind, minutes] of Object.entries({ ratings, figures })) if (minutes !== null) db.prepare("INSERT INTO evenings VALUES (?, ?, ?)").run(kind, day, minutes);
}

/** Worked out and not measured: prices are asked for 75 minutes after the close, and the release is out after about 100. For an app's first evening. */
const USUAL = { ratings: 90, figures: 110 };

/** For the app at home, which has always a time to name. The night's files say their own. */
export function homeTimes(): DataTimes {
  const { ratings, figures } = dataTimes();
  return { ratings: ratings ?? USUAL.ratings, figures: figures ?? USUAL.figures };
}
