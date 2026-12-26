// Why there's no volume of the day in the evening: our source has only an early one for hours, so it comes with the
// night that is made in the morning.
import { isSession, newYork } from "../shared/calendar.ts";
import { phaseAt } from "../shared/live.ts";
import { HOME } from "../shared/ready.ts";
import { pastDay } from "./past.ts";
import { NIGHT } from "./place.ts";

const LATER = "The day's volume comes by the next morning";
/** The morning's night is there by then, in minutes of the day in New York. */
const THERE = 7 * 60;

const dayBefore = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);

/** Whether prices with it are still to come: from the close until the next morning. At home they come with the evening's. */
export function isComing(night: string | null, now: number): boolean {
  if (!night) return false;
  const { day, minutes } = newYork(now);
  if (night.startsWith(HOME)) return phaseAt(now) === "after" && night.slice(HOME.length, HOME.length + 10) < day;
  return phaseAt(now) === "after" || (minutes < THERE && isSession(dayBefore(day)));
}

/** What to say where a figure of the day's volume is missing; undefined for other figures, and where nothing says that it comes. */
export const laterVolume = (key: string): string | undefined =>
  (key === "volume" || key === "volumeVsAverage") && !pastDay() && isComing(globalThis.localStorage?.getItem(NIGHT) ?? null, Date.now()) ? LATER : undefined;
