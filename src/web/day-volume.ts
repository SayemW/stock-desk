// Why there's no volume of the day in the evening: our source says it for many stocks at once only provisionally, so it
// comes with the whole prices, after the first ratings.
import { newYork } from "../shared/calendar.ts";
import { phaseAt } from "../shared/live.ts";
import { HOME } from "../shared/ready.ts";
import { pastDay } from "./past.ts";
import { NIGHT } from "./place.ts";

const LATER = "The day's volume comes later this evening";

/** Whether prices with it are still to come today. A first round's night has none of its day. */
export const isComing = (night: string | null, now: number) =>
  !!night && phaseAt(now) === "after" && (night.endsWith("-first") || night.replace(HOME, "").slice(0, 10) < newYork(now).day);

/** What to say where a figure of the day's volume is missing; undefined for other figures, and where nothing says that it comes. */
export const laterVolume = (key: string): string | undefined =>
  (key === "volume" || key === "volumeVsAverage") && !pastDay() && isComing(globalThis.localStorage?.getItem(NIGHT) ?? null, Date.now()) ? LATER : undefined;
