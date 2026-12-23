// What the data is from, in one line of the top bar and in the card behind it. Only what is really there is said.
import { closedAt, closesAt, isHalfDay, isOpen, isSession, newYork, OPENS, sessionBefore } from "../shared/calendar.ts";
import { missingDay } from "../shared/due.ts";
import type { DataTimes } from "../shared/types.ts";
import { clock, type Known, type Sign } from "./arriving.ts";
import { dayText, shortDay } from "./format.ts";

export interface State extends Known {
  /** When the newest price heard traded, in ms; 0 for none. */
  newest: number;
  times?: DataTimes;
  /** The day of the company figures, where it isn't that of the ratings. */
  figuresDay?: string;
}

const MINUTE = 60_000, DAY = 86_400_000;
/** So long after the last trade prices still count as coming in. */
const LIVE = 3 * MINUTE;
/** Later than usual by so much, something is late. */
const GRACE = 60 * MINUTE;

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const nameOf = (day: string) => weekday.format(Date.parse(day));
/** "Tue"; a day more than six days back by its date, as there's a nearer Tuesday. */
const dayName = (day: string, today: string) => (Date.parse(today) - Date.parse(day) > 6 * DAY ? shortDay(day) : nameOf(day));
/** The day where the person is: a trade on Tuesday afternoon in New York is on Wednesday in Tokyo. */
const dayHere = (at: number) => new Date(at).toLocaleDateString("en-CA");
const longDay = (day: string) => `${nameOf(day)}, ${shortDay(day)}`;

function sessionAfter(day: string): string {
  let next = day;
  do next = new Date(Date.parse(next) + DAY).toISOString().slice(0, 10); while (!isSession(next));
  return next;
}

/** The latest session that has begun. */
function begunBy(now: number): string {
  const { day, minutes } = newYork(now);
  return isSession(day) && minutes >= OPENS ? day : sessionBefore(day);
}

const isLive = (newest: number, now: number) => isOpen(now) && now - newest < LIVE;

/** Whether that session's day is today for the exchange and for whoever reads it. */
const isToday = (session: string, now: number) => session === newYork(now).day && dayHere(now) === dayHere(closedAt(session));

/** When data of a session is there, by the last evenings, rounded up to ten minutes; null where nothing is measured. */
const dueAt = (session: string, minutes: number | null | undefined) => (minutes ? Math.ceil((closedAt(session) + minutes * MINUTE) / (10 * MINUTE)) * 10 * MINUTE : null);

const CLICK = "What the prices, ratings and company figures are from";

/** After the close, before that session's ratings are there. */
function waiting({ day, times, busy }: State & { day: string }, session: string, now: number): Sign {
  const due = dueAt(session, times?.ratings), from = `Ratings from ${dayName(day, session)}`;
  if (!busy && day < sessionBefore(session)) return { what: "ratings", text: `${from}, newer ones are late`, short: from, title: CLICK };
  const isHere = isToday(session, now), whose = isHere ? "today" : nameOf(session);
  if (!busy && (due ? now > due + GRACE : missingDay(day, now))) return { what: "ratings", text: `${from}, ${whose}'s are late`, short: from, title: CLICK };
  const what = `${isHere ? "Today" : whose}'s ratings`;
  if (due && now <= due) return { what: "waiting", text: `${what} around ${clock(due)}`, short: `Ratings ${clock(due)}`, title: CLICK };
  const unmeasured = isHere ? "later today" : "still to come";
  return { what: "waiting", text: `${what} ${due ? "soon" : unmeasured}`, short: from, title: CLICK };
}

/** The line, while nothing is on its way; null while there are no ratings. */
export function lineOf(state: State, now: number): Sign | null {
  const { day, companies, newest, busy } = state, session = begunBy(now);
  if (!day) return null;
  const figures: Sign | null = companies ? { what: "ratings", text: `Company figures from ${shortDay(companies)}`, short: `Figures ${shortDay(companies)}`, title: CLICK } : null;
  if (isOpen(now)) {
    if (!busy && day < sessionBefore(session)) return waiting({ ...state, day }, session, now);
    if (figures) return figures;
    const text = `Ratings from ${dayName(day, session)}`;
    return isLive(newest, now) ? { what: "live", text: `Live · r${text.slice(1)}`, short: "Live", title: CLICK } : { what: "ratings", text, short: text, title: CLICK };
  }
  if (day < session) return waiting({ ...state, day }, session, now);
  return figures ?? { what: "fresh", text: "Up to date", short: "Up to date", title: CLICK };
}

/** The day that something is from, and when the next is there. */
function dated(day: string | null, minutes: number | null | undefined, now: number): string {
  const session = begunBy(now), next = day && day >= session ? sessionAfter(session) : session, due = dueAt(next, minutes);
  const when = !due ? `after ${isToday(next, now) ? "today" : nameOf(next)}'s close` : due < now ? "soon" : `${dayHere(due) === dayHere(now) ? "" : `${nameOf(dayHere(due))} `}around ${clock(due)}`;
  // Nothing measured, and the close is over.
  return [day ? longDay(day) : "Not there yet", !due && closedAt(next) < now ? "newer ones to come" : `next ${when}`].join(" · ");
}

function nextSession(now: number): string {
  const { day, minutes } = newYork(now), next = isSession(day) && minutes < OPENS ? day : sessionAfter(day), closes = closedAt(next);
  return [longDay(next), isHalfDay(next) && `closes early, ${dayHere(closes) === next ? "" : `${nameOf(dayHere(closes))} `}${clock(closes)}`].filter(Boolean).join(" · ");
}

/** The lines of the card: what, and from when. */
export function cardOf({ day, companies, newest, times, figuresDay }: State, now: number): [string, string][] {
  const traded = newest ? newYork(newest) : null, prices = traded && (!day || traded.day > day) ? traded.day : day;
  // During the day the last trade; once it's over the close.
  const isPart = traded && isOpen(now) && traded.minutes < closesAt(traded.day);
  return [
    ["Prices", isLive(newest, now) ? "Live" : !prices ? "Not there yet" : isPart ? `${longDay(dayHere(newest))}, ${clock(newest)}` : `${longDay(prices)}, close`],
    ["Ratings and screens", dated(day, times?.ratings, now)],
    ["Company figures", dated(companies ?? figuresDay ?? day, times?.figures, now)],
    ["Next trading day", nextSession(now)],
  ];
}

/** For the printed page. */
export const asOf = ({ day, newest }: Pick<State, "day" | "newest">) =>
  [newest ? `Prices ${dayText(dayHere(newest))}, ${clock(newest)}` : "", day && `${newest ? "ratings" : "Ratings"} ${dayText(day)}`].filter(Boolean).join(" · ");
