// What the top bar says while data is on its way, or can't come. Otherwise the line of `data-line.ts` has the place.
import type { Arriving } from "../shared/arriving.ts";
import { easternTime } from "../shared/eastern.ts";
import { dayText, shortDay } from "./format.ts";

/** "first": minutes after the bell, without the day's volumes. "early": before the day's company figures. */
export type Round = "first" | "early";

export interface Known {
  arriving?: Arriving | null;
  /** The session that prices and ratings are of. */
  day: string | null;
  /** The day of the company figures, where their daily update is late. */
  companies?: string | null;
  /** Which of an evening's rounds these ratings are of, where the whole night is still to come. */
  round?: Round;
  /** How many stocks' prices of the newest session are still to come; missing on the website. */
  lacking?: number;
  /** Something is being fetched or worked out: nothing counts as late meanwhile. */
  busy?: boolean;
}

export interface Sign {
  /** By which it's known that another begins. */
  what: Arriving["what"] | "done" | "live" | "ratings" | "waiting" | "fresh";
  text: string;
  /** For a narrow window. */
  short: string;
  title: string;
  /** How much of it is done, from 0 to 1. */
  part?: number;
}

const count = (n: number) => n.toLocaleString("en-US");
const GOES_ON = "If you close the app, it carries on where it stopped.";

function onItsWay({ what, from, minutes, done, of }: Arriving): Sign {
  const isFirst = what === "first", now = isFirst ? "Getting prices" : `Catching up${from ? ` from ${shortDay(from)}` : ""}`;
  return {
    what, part: of ? done / of : 0, short: isFirst ? now : "Catching up",
    text: now + (minutes ? `, about ${minutes} min left` : ""),
    title: `Closing prices of ${count(done)} of ${count(of)} stocks are there. ${isFirst ? "Changes, averages and screens on them come with these; the published ratings are there already." : "Stocks still waiting show no older numbers as today's."} A stock you open comes whole at once. ${GOES_ON}`,
  };
}

function stopped(what: "offline" | "refused", from: string | null, again: string | null): Sign {
  const day = from && shortDay(from), of = from ? `Prices are from ${dayText(from)}. ` : "";
  if (what === "offline") return { what, text: day ? `Offline, prices from ${day}` : "Offline", short: "Offline", title: `${of}There's no connection to the internet. What is here already works, and newer data comes once the connection is back.` };
  const old = day ? `Prices from ${day}` : "No prices yet";
  return { what, text: old + (again ? `, trying again at ${easternTime(Date.parse(again))}` : ""), short: old, title: `${of}Yahoo doesn't give out any right now. What is here already works, and the app keeps trying.` };
}

/** What there is to know now; null where that's nothing. */
export function signOf({ arriving, day }: Pick<Known, "arriving" | "day">, isOnline: boolean): Sign | null {
  const what = arriving?.what;
  if (!isOnline || what === "offline") return stopped("offline", arriving?.from ?? day, null);
  if (what === "refused") return stopped(what, arriving!.from ?? day, arriving!.again);
  return what === "first" || what === "behind" ? onItsWay(arriving!) : null;
}

/** What is said for a moment when the very first prices are in; after days away the line itself says how things are. */
export const doneAfter = (before: Sign["what"] | undefined, next: Sign | null): Sign | null =>
  (!next && before === "first" ? { what: "done", text: "Prices ready", short: "Prices ready", title: "The latest closing prices are there." } : null);
