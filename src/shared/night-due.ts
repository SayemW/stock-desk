// When a night has to be made.
import { lastClosedSession, newYork, OPENS } from "./calendar.ts";
import { AGAIN, FORM, formOf } from "./ready.ts";

/** Minutes after the close by which late trades are in the day's bar. */
export const SETTLED = 60;

/** A night takes about an hour. */
const TAKES = 90;

/** From three in New York, and over before trading begins: Yahoo has had the night to list a split, and still tells the close before. */
export function isMorning(now: number): boolean {
  const { minutes } = newYork(now);
  return minutes >= 3 * 60 && minutes < OPENS - TAKES;
}

/** Whether the night with this name, null for none, has to be made: asked by GitHub's timer and by the host's. */
export const isDue = (online: string | null, now: number) =>
  !online?.startsWith(`${lastClosedSession(now, SETTLED)}-`) || formOf(online) !== FORM || (online.endsWith(AGAIN) && isMorning(now));
