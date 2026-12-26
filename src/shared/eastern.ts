// Every time that is shown, for all readers alike: on New York's clock, "4:00 PM ET". No other way of writing one is used.
import { newYork } from "./calendar.ts";

/** "4:00 PM", from the minutes since midnight. Only where "ET" stands once for many of them, such as along an axis. */
export const timeOfDay = (minutes: number) =>
  `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${minutes % 1440 < 720 ? "AM" : "PM"}`;

export const eastern = (minutes: number) => `${timeOfDay(minutes)} ET`;
export const easternTime = (at: number) => eastern(newYork(at).minutes);
/** For about when: a full hour without its zeros, "6 PM ET". */
export const easternHour = (at: number) => easternTime(at).replace(":00", "");
