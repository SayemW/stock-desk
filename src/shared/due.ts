// By when a day's data has to be out. The page, the message to the owner and whatever starts a missed
// build go by this one rule.
import { closedAt, newYork, isSession, sessionBefore } from "./calendar.ts";

/** The build starts several times a night: by now all but the last of them have had their chance. */
const HOURS = 12;

/** The newest session whose data has to be out by now. */
export function dueDay(now: number): string {
  const today = newYork(now).day;
  let day = isSession(today) ? today : sessionBefore(today);
  while (closedAt(day) + HOURS * 3_600_000 > now) day = sessionBefore(day);
  return day;
}

/** The newest day that is missing, if all there is goes up to `day`; null where nothing is late. */
export function missingDay(day: string | null, now: number): string | null {
  const due = dueDay(now);
  return day !== null && day >= due ? null : due;
}
