// Whether a night's files still have to be made. The host's clock, which starts the build, and the build's own
// step go by this one rule.
import { closedAt, lastClosedSession, newYork, OPENS } from "./calendar.ts";
import { AGAIN, EARLY, FIRST, FORM, formOf } from "./ready.ts";

/** Minutes after the close by which late trades are in the day's bar. */
export const SETTLED = 60;

/** Minutes after the close by which the first round may begin: the closing auctions are over then. */
export const AFTER_BELL = 5;
/** By so many minutes after the close it has to have begun, and to be sent, or it's left out: the early night begins at 60 or some minutes later. */
const FIRST_BY = { begin: 25, send: 60 };

/** A night takes about an hour. */
const TAKES = 90;

/** From three in New York, and over before trading begins: Yahoo has had the night to list a split, and still tells the close before. */
export function isMorning(now: number): boolean {
  const { minutes } = newYork(now);
  return minutes >= 3 * 60 && minutes < OPENS - TAKES;
}

/** How the night that is online stands to `session`: of a day before it, of that day, or of a later one, as the first round is before the day is final. */
const against = (online: string, session: string) => Math.sign(online.slice(0, 10).localeCompare(session));

/**
 * Yes unless those of the last session are online, whole and in the form that this code makes. In the morning also where a
 * price's jump was unexplained or many volumes weren't settled. `online` is the night's name. Nothing goes over one of a later day.
 */
export function isDue(online: string | null, now: number): boolean {
  if (online === null || formOf(online) !== FORM) return true;
  const its = against(online, lastClosedSession(now, SETTLED));
  return its < 0 || (its === 0 && (online.endsWith(FIRST) || online.endsWith(EARLY) || (online.endsWith(AGAIN) && isMorning(now))));
}

/**
 * Whether an early night has its place: only where none of the last session is online but the first round's. Where this code makes
 * another form, page and night change over together, and that waits for the whole night.
 */
export function isEarlyDue(online: string | null, now: number): boolean {
  if (online === null || formOf(online) !== FORM) return false;
  const its = against(online, lastClosedSession(now, SETTLED));
  return its < 0 || (its === 0 && online.endsWith(FIRST));
}

/** Minutes since the bell of a session at which the first round is started, and started again where that came to nothing. */
const STARTS = [5, 9, 13, 17, 21];
export const isFirstStart = (now: number) => STARTS.includes(Math.floor((now - closedAt(lastClosedSession(now))) / 60_000));

/** Whether the first round has its place: soon after the bell, and only over a night of a day before. `what`: whether it's to begin or to be sent. */
export function isFirstDue(online: string | null, now: number, what: keyof typeof FIRST_BY): boolean {
  const session = lastClosedSession(now, AFTER_BELL);
  return online !== null && formOf(online) === FORM && against(online, session) < 0 && now < closedAt(session) + FIRST_BY[what] * 60_000;
}
