// When an evening's data was there, on the last evenings: for the top bar's "New ratings around 2:30 PM".
import { closedAt, lastClosedSession } from "../shared/calendar.ts";
import type { DataTimes } from "../shared/types.ts";
import { EARLY } from "./catch-up.ts";
import { db } from "./db.ts";

db.exec("CREATE TABLE IF NOT EXISTS evenings (kind TEXT, day TEXT, minutes INTEGER NOT NULL, PRIMARY KEY (kind, day))");

/** So many evenings count. */
const EVENINGS = 5;
/** The ratings go by the prices of some minutes after the close, and the figures come after the final ones; an app started later than that shows nothing of the pace. */
const BEGUN = { ratings: EARLY * 60_000, figures: 75 * 60_000 };
/** Ready later than that, something was in the way. */
const MOST = 6 * 60;

/** That day's data is in use here from now on. Counts only for the latest session, and where the app has been running since its prices were due. */
export function noteReady(kind: keyof DataTimes, day: string, now = Date.now(), started = now - process.uptime() * 1000): void {
  const minutes = Math.round((now - closedAt(day)) / 60_000);
  if (day !== lastClosedSession(now) || started > closedAt(day) + BEGUN[kind] || minutes > MOST) return;
  db.prepare("INSERT OR IGNORE INTO evenings VALUES (?, ?, ?)").run(kind, day, minutes);
}

/** The middle one of the last evenings; null while there are none. */
function middle(kind: keyof DataTimes): number | null {
  const all = db.prepare("SELECT minutes FROM evenings WHERE kind = ? ORDER BY day DESC LIMIT ?").all(kind, EVENINGS).map((r) => Number(r.minutes)).sort((a, b) => a - b);
  return all[Math.floor(all.length / 2)] ?? null;
}

export const dataTimes = (): DataTimes => ({ ratings: middle("ratings"), figures: middle("figures") });

/**
 * For the website, whose rounds begin by the clock: the first is there some 21 minutes after the close, and the night with SEC's part some 190,
 * as measured on 24 December 2026. With a little more, as a day with many reports takes longer. On the machine that makes the files nothing is measured, as it's a new one each time.
 */
export const ONLINE: DataTimes = { ratings: 25, figures: 200 };

/** Worked out and not measured: all prices are asked for from 20 minutes after the close on, which takes some minutes, and the release is out after about 100. For an app's first evening. */
const USUAL = { ratings: 30, figures: 110 };

/** For the app at home, which has always a time to name. The night's files say their own. */
export function homeTimes(): DataTimes {
  const { ratings, figures } = dataTimes();
  return { ratings: ratings ?? USUAL.ratings, figures: figures ?? USUAL.figures };
}
