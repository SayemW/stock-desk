// What the data is from, in one line of the top bar and in the card behind it. Only what is really there is said.
import { closedAt, closesAt, isHalfDay, isOpen, isSession, newYork, OPENS, sessionAfter, sessionBefore } from "../shared/calendar.ts";
import { missingDay } from "../shared/due.ts";
import { easternHour, easternTime } from "../shared/eastern.ts";
import type { DataTimes } from "../shared/types.ts";
import type { Known, Sign } from "./arriving.ts";
import { dayText, shortDay } from "./format.ts";

export interface State extends Known {
  /** When the newest price heard traded, in ms; 0 for none. */
  newest: number;
  /** Why the open stock's price of today can't be had just now. */
  late?: string | undefined;
  times?: DataTimes;
  /** The day of the company figures, where it isn't that of the ratings. */
  figuresDay?: string;
}

const MINUTE = 60_000, DAY = 86_400_000;
/** So long after the last trade prices still count as coming in. */
const LIVE = 3 * MINUTE;
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const nameOf = (day: string) => weekday.format(Date.parse(day));
/** "Tue"; a day more than six days back by its date, as there's a nearer Tuesday. */
const dayName = (day: string, today: string) => (Date.parse(today) - Date.parse(day) > 6 * DAY ? shortDay(day) : nameOf(day));
const dayOf = (at: number) => newYork(at).day;
const longDay = (day: string) => `${nameOf(day)}, ${shortDay(day)}`;

/** The latest session that has begun. */
function begunBy(now: number): string {
  const { day, minutes } = newYork(now);
  return isSession(day) && minutes >= OPENS ? day : sessionBefore(day);
}

const isLive = (newest: number, now: number) => isOpen(now) && now - newest < LIVE;

/** When data of a session is there, by the last evenings, rounded up to ten minutes; null where nothing is measured. */
const dueAt = (session: string, minutes: number | null | undefined) => (minutes ? Math.ceil((closedAt(session) + minutes * MINUTE) / (10 * MINUTE)) * 10 * MINUTE : null);

const CLICK = "What the prices, ratings and company figures are from";

/** Before a time that isn't today's. */
const dayIfOther = (at: number, now: number) => (dayOf(at) === dayOf(now) ? "" : `${nameOf(dayOf(at))} `);

/** About half of all evenings come after the middle one, and an open page sees a new night some minutes later. */
const GRACE = 10 * MINUTE;

/** "around 6 PM ET", and in the last hour "in about 10 min"; null once that time has well passed. */
function whenOf(due: number, now: number): string | null {
  if (now >= due + GRACE) return null;
  if (due - now > 60 * MINUTE) return `${dayIfOther(due, now)}around ${easternHour(due)}`;
  return `in about ${Math.max(1, Math.ceil((due - now) / (5 * MINUTE))) * 5} min`;
}

const SLOW = "Taking longer than usual";

/** After the close, before that session's ratings are there. */
function waiting({ day, times, busy }: State & { day: string }, session: string, now: number): Sign {
  const due = dueAt(session, times?.ratings), from = `Ratings from ${dayName(day, session)}`;
  if (!busy && day < sessionBefore(session)) return { what: "ratings", text: `${from}, newer ones are late`, short: from, title: CLICK };
  if (!busy && missingDay(day, now)) return { what: "ratings", text: `${from}, ${nameOf(session)}'s are late`, short: from, title: CLICK };
  if (!due) return { what: "ratings", text: from, short: from, title: CLICK };
  const when = whenOf(due, now);
  return { what: "waiting", text: when ? `New ratings ${when}` : SLOW, short: when ? `Ratings ${when.replace(/(around|about) /, "")}` : "Taking longer", title: CLICK };
}

/** An evening's rounds, without a word of when they are there: from the first one's on, in minutes after the close. */
const ROUNDS = { from: 15, to: 180 };

/** Whether new ratings may come any minute: while an evening's rounds do, and from five before their usual time on, for an hour. */
export function isNear({ day, times, round }: State, now: number): boolean {
  const session = begunBy(now), since = (now - closedAt(session)) / MINUTE;
  if (day && (day < session || round) && since >= ROUNDS.from && since < ROUNDS.to) return true;
  const due = !isOpen(now) && day && day < session ? dueAt(session, times?.ratings) : null;
  return due !== null && now >= due - 5 * MINUTE && now < due + 60 * MINUTE;
}

const stocks = (n: number) => `${n.toLocaleString("en-US")} stock${n === 1 ? "" : "s"}`;
/** Of the newest session alone: of an older one they are all there. */
const toCome = (day: string, lacking: number | undefined, now: number) => (lacking && day >= begunBy(now) ? ` · ${stocks(lacking)} to come` : "");

/** The line, while nothing is on its way; null while there are no ratings. */
export function lineOf(state: State, now: number): Sign | null {
  const { day, companies, newest, busy, lacking, late } = state, session = begunBy(now);
  if (!day) return null;
  const figures: Sign | null = companies ? { what: "ratings", text: `Company figures from ${shortDay(companies)}`, short: `Figures ${shortDay(companies)}`, title: CLICK } : null;
  if (isOpen(now)) {
    if (!busy && day < sessionBefore(session)) return waiting({ ...state, day }, session, now);
    if (figures) return figures;
    if (late) return { what: "waiting", text: "Waiting for new prices", short: "Waiting for prices", title: CLICK };
    const text = `Ratings from ${dayName(day, session)}`;
    return isLive(newest, now) ? { what: "live", text: `Live · r${text.slice(1)}`, short: "Live", title: CLICK } : { what: "ratings", text, short: text, title: CLICK };
  }
  if (day < session) return waiting({ ...state, day }, session, now);
  if (figures) return figures;
  if (lacking) return { what: "waiting", text: `Prices of ${stocks(lacking)} still to come`, short: `${stocks(lacking)} to come`, title: CLICK };
  return { what: "fresh", text: "Up to date", short: "Up to date", title: CLICK };
}

/** The day that something is from, and when the next is there. */
function dated(day: string | null, minutes: number | null | undefined, now: number): string {
  const session = begunBy(now), next = day && day >= session ? sessionAfter(session) : session, due = dueAt(next, minutes);
  const when = due && whenOf(due, now), from = day ? longDay(day) : "Not there yet";
  if (day && missingDay(day, now)) return `${from} · the next is late`;
  return due ? `${from} · ${when ? `next ${when}` : SLOW.toLowerCase()}` : from;
}

function nextSession(now: number): string {
  const { day, minutes } = newYork(now), next = isSession(day) && minutes < OPENS ? day : sessionAfter(day);
  return [longDay(next), isHalfDay(next) && `closes early, ${easternTime(closedAt(next))}`].filter(Boolean).join(" · ");
}

/** Prices, in the card. */
function pricesOf({ day, newest, lacking, late }: State, now: number): string {
  if (late && isOpen(now)) return `Waiting for Yahoo (${late})`;
  if (isLive(newest, now)) return "Live";
  const traded = newest ? newYork(newest) : null, prices = traded && (!day || traded.day > day) ? traded.day : day;
  if (!prices) return "Not there yet";
  // During the day the last trade; once it's over the close.
  const isPart = traded && isOpen(now) && traded.minutes < closesAt(traded.day);
  return isPart ? `${longDay(traded.day)}, ${easternTime(newest)}` : `${longDay(prices)}, close${prices === day ? toCome(day, lacking, now) : ""}`;
}

/** The lines of the card: what, and from when. */
export function cardOf(state: State, now: number): [string, string][] {
  const { day, companies, times, figuresDay } = state;
  return [
    ["Prices", pricesOf(state, now)],
    ["Ratings and screens", dated(day, times?.ratings, now)],
    ["Company figures", dated(companies ?? figuresDay ?? day, times?.figures, now)],
    ["Next trading day", nextSession(now)],
  ];
}

/** For the printed page. */
export const asOf = ({ day, newest }: Pick<State, "day" | "newest">) =>
  [newest ? `Prices ${dayText(dayOf(newest))}, ${easternTime(newest)}` : "", day && `${newest ? "ratings" : "Ratings"} ${dayText(day)}`].filter(Boolean).join(" · ");
