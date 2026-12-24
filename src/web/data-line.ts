// What the data is from, in one line of the top bar and in the card behind it. Only what is really there is said.
import { closedAt, closesAt, isHalfDay, isOpen, isSession, newYork, OPENS, sessionBefore } from "../shared/calendar.ts";
import { missingDay } from "../shared/due.ts";
import type { DataTimes } from "../shared/types.ts";
import { clock, type Known, type Sign } from "./arriving.ts";
import type { Expected } from "./files.ts";
import { dayText, shortDay } from "./format.ts";

export interface State extends Known {
  /** When the newest price heard traded, in ms; 0 for none. */
  newest: number;
  times?: DataTimes;
  /** The day of the company figures, where it isn't that of the ratings. */
  figuresDay?: string;
  /** What the host knows of the evening under way. */
  expected?: Expected | null;
}

const MINUTE = 60_000, DAY = 86_400_000;
/** So long after the last trade prices still count as coming in. */
const LIVE = 3 * MINUTE;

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

const upToTen = (at: number) => Math.ceil(at / (10 * MINUTE)) * 10 * MINUTE;

const CLICK = "What the prices, ratings and company figures are from";

/** "6 PM", "2:30 PM"; where that's another day for whoever reads it, with the day before it. */
const hourOf = (at: number) => clock(at).replace(":00", "");
const dayIfOther = (at: number, now: number) => (dayHere(at) === dayHere(now) ? "" : `${nameOf(dayHere(at))} `);

/** About half of all evenings come after the middle one, and an open page sees a new night some minutes later. */
const GRACE = 10 * MINUTE;

/** "around 6 PM", and in the last hour "in about 10 min"; null once that time has well passed. */
function whenOf(due: number, now: number): string | null {
  if (now >= due + GRACE) return null;
  if (due - now > 60 * MINUTE) return `${dayIfOther(due, now)}around ${hourOf(due)}`;
  return `in about ${Math.max(1, Math.ceil((due - now) / (5 * MINUTE))) * 5} min`;
}

const SLOW = "Taking longer than usual";

/**
 * When data of a session is there: by the last evenings, and where the host knows how far this one is, by that. `when` is null
 * once both have well passed, and `isSlow` says that the usual time has. Null where nothing is known.
 */
function nextOf(kind: keyof DataTimes, session: string, { times, expected }: Pick<State, "times" | "expected">, now: number): { due: number; when: string | null; isSlow: boolean } | null {
  const minutes = times?.[kind], usual = minutes ? upToTen(closedAt(session) + minutes * MINUTE) : 0;
  const known = (expected?.session === session && expected[kind]) || 0, better = upToTen(known);
  const due = now < better + GRACE ? better : Math.max(usual, better);
  return due ? { due, when: whenOf(due, now), isSlow: now >= (usual || better) + GRACE } : null;
}

const slowly = (when: string | null) => SLOW + (when ? `, now ${when}` : "");

/** After the close, before that session's ratings are there. */
function waiting(state: State & { day: string }, session: string, now: number): Sign {
  const { day, busy } = state, next = nextOf("ratings", session, state, now), from = `Ratings from ${dayName(day, session)}`;
  if (!busy && day < sessionBefore(session)) return { what: "ratings", text: `${from}, newer ones are late`, short: from, title: CLICK };
  // A time that is still ahead then is one that the host knows.
  if (!busy && missingDay(day, now) && !next?.when) return { what: "ratings", text: `${from}, ${nameOf(session)}'s are late`, short: from, title: CLICK };
  if (!next) return { what: "ratings", text: from, short: from, title: CLICK };
  const { when, isSlow } = next;
  return { what: "waiting", text: isSlow ? slowly(when) : `New ratings ${when}`, short: when ? `Ratings ${when.replace(/(around|about) /, "")}` : "Taking longer", title: CLICK };
}

/** Whether new ratings may come any minute: from five before their time on, for an hour. */
export function isNear(state: State, now: number): boolean {
  const { day } = state, session = begunBy(now), next = !isOpen(now) && day && day < session ? nextOf("ratings", session, state, now) : null;
  return next !== null && now >= next.due - 5 * MINUTE && now < next.due + 60 * MINUTE;
}

const stocks = (n: number) => `${n.toLocaleString("en-US")} stock${n === 1 ? "" : "s"}`;

/** The line, while nothing is on its way; null while there are no ratings. */
export function lineOf(state: State, now: number): Sign | null {
  const { day, companies, newest, busy, lacking } = state, session = begunBy(now);
  if (!day) return null;
  const figures: Sign | null = companies ? { what: "ratings", text: `Company figures from ${shortDay(companies)}`, short: `Figures ${shortDay(companies)}`, title: CLICK } : null;
  if (isOpen(now)) {
    if (!busy && day < sessionBefore(session)) return waiting({ ...state, day }, session, now);
    if (figures) return figures;
    const text = `Ratings from ${dayName(day, session)}`;
    return isLive(newest, now) ? { what: "live", text: `Live · r${text.slice(1)}`, short: "Live", title: CLICK } : { what: "ratings", text, short: text, title: CLICK };
  }
  if (day < session) return waiting({ ...state, day }, session, now);
  if (figures) return figures;
  if (lacking) return { what: "waiting", text: `Prices of ${stocks(lacking)} still to come`, short: `${stocks(lacking)} to come`, title: CLICK };
  return { what: "fresh", text: "Up to date", short: "Up to date", title: CLICK };
}

/** The day that something is from, and when the next is there. */
function dated(kind: keyof DataTimes, day: string | null, state: State, now: number): string {
  const session = begunBy(now), next = nextOf(kind, day && day >= session ? sessionAfter(session) : session, state, now), from = day ? longDay(day) : "Not there yet";
  if (day && missingDay(day, now) && !next?.when) return `${from} · the next is late`;
  return next ? `${from} · ${next.isSlow ? slowly(next.when).replace("T", "t") : `next ${next.when}`}` : from;
}

function nextSession(now: number): string {
  const { day, minutes } = newYork(now), next = isSession(day) && minutes < OPENS ? day : sessionAfter(day), closes = closedAt(next);
  return [longDay(next), isHalfDay(next) && `closes early, ${dayHere(closes) === next ? "" : `${nameOf(dayHere(closes))} `}${clock(closes)}`].filter(Boolean).join(" · ");
}

/** The lines of the card: what, and from when. */
export function cardOf(state: State, now: number): [string, string][] {
  const { day, companies, newest, figuresDay, lacking } = state, traded = newest ? newYork(newest) : null, prices = traded && (!day || traded.day > day) ? traded.day : day;
  // During the day the last trade; once it's over the close.
  const isPart = traded && isOpen(now) && traded.minutes < closesAt(traded.day);
  return [
    ["Prices", isLive(newest, now) ? "Live" : !prices ? "Not there yet" : isPart ? `${longDay(dayHere(newest))}, ${clock(newest)}` : `${longDay(prices)}, close${lacking && prices === day && day >= begunBy(now) ? ` · ${stocks(lacking)} to come` : ""}`],
    ["Ratings and screens", dated("ratings", day, state, now)],
    ["Company figures", dated("figures", companies ?? figuresDay ?? day, state, now)],
    ["Next trading day", nextSession(now)],
  ];
}

/** For the printed page. */
export const asOf = ({ day, newest }: Pick<State, "day" | "newest">) =>
  [newest ? `Prices ${dayText(dayHere(newest))}, ${clock(newest)}` : "", day && `${newest ? "ratings" : "Ratings"} ${dayText(day)}`].filter(Boolean).join(" · ");
