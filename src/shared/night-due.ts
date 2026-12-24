// Whether a night's files still have to be made. The host's clock, which starts the build, and the build's own
// step go by this one rule.
import { lastClosedSession, newYork, OPENS } from "./calendar.ts";
import { AGAIN, EARLY, FORM, formOf } from "./ready.ts";

/** Minutes after the close by which late trades are in the day's bar. */
export const SETTLED = 60;

/** A night takes about an hour. */
const TAKES = 90;

/** From three in New York, and over before trading begins: Yahoo has had the night to list a split, and still tells the close before. */
export function isMorning(now: number): boolean {
  const { minutes } = newYork(now);
  return minutes >= 3 * 60 && minutes < OPENS - TAKES;
}

/**
 * Yes unless those of the last session are online, whole and in the form that this code makes. In the morning also where a
 * price's jump was unexplained. `online` is the night's name.
 */
export const isDue = (online: string | null, now: number) =>
  !online?.startsWith(`${lastClosedSession(now, SETTLED)}-`) || formOf(online) !== FORM || online.endsWith(EARLY) || (online.endsWith(AGAIN) && isMorning(now));
