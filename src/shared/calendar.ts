// When the New York exchanges trade: days, holidays and half days. Days are YYYY-MM-DD in New York.

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(at(day)).getUTCDay();
const plus = (day: string, days: number) => iso(at(day) + days * DAY);
const date = (year: number, month: number, day: number) => iso(Date.UTC(year, month - 1, day));

/** The nth given weekday (0 is Sunday) of a month. */
function nth(year: number, month: number, wanted: number, n: number): string {
  const first = date(year, month, 1);
  return plus(first, ((wanted - weekday(first) + 7) % 7) + 7 * (n - 1));
}

/** Two days before Easter Sunday (the Gregorian computus). */
function goodFriday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - Math.floor(b / 4) - g + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return plus(date(year, Math.floor(n / 31), (n % 31) + 1), -2);
}

/** A holiday on a Saturday is kept on the Friday, one on a Sunday on the Monday. */
function observed(day: string): string {
  return plus(day, { 0: 1, 6: -1 }[weekday(day)] ?? 0);
}

/** Closed for a day of mourning or a storm: no rule gives these. */
const CLOSED = ["2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09"];

/** Trading ended early, and no rule gives these either: the minutes since midnight in New York. */
const EARLY: Readonly<Record<string, number>> = { "1997-12-26": 13 * 60, "1999-12-31": 13 * 60, "2003-12-26": 13 * 60 };

const years = new Map<number, Set<string>>();

function holidays(year: number): Set<string> {
  let found = years.get(year);
  if (!found) {
    const newYear = date(year, 1, 1);
    const lastOfMay = nth(year, 6, 1, 1);
    found = new Set([
      // On a Saturday it isn't kept: the Friday is the last day of the exchange's year.
      weekday(newYear) === 6 ? newYear : observed(newYear),
      nth(year, 1, 1, 3), // Martin Luther King Jr. Day
      nth(year, 2, 1, 3), // Presidents' Day
      goodFriday(year),
      plus(lastOfMay, -7), // Memorial Day, the Monday before June's first
      ...(year >= 2022 ? [observed(date(year, 6, 19))] : []),
      observed(date(year, 7, 4)),
      nth(year, 9, 1, 1), // Labor Day
      nth(year, 11, 4, 4), // Thanksgiving
      observed(date(year, 12, 25)),
      ...CLOSED.filter((d) => d.startsWith(`${year}-`)),
    ]);
    years.set(year, found);
  }
  return found;
}

export function isSession(day: string): boolean {
  const w = weekday(day);
  return w !== 0 && w !== 6 && !holidays(Number(day.slice(0, 4))).has(day);
}

/** Trading stops early: at 13:00 before Independence Day and Christmas and after Thanksgiving, and on the days of the list. */
export function isHalfDay(day: string): boolean {
  const year = Number(day.slice(0, 4));
  return isSession(day) && (day.endsWith("-07-03") || day.endsWith("-12-24") || day === plus(nth(year, 11, 4, 4), 1) || day in EARLY);
}

const clock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

/** The latest minutes asked for: working one out takes long where it's done for every stock at once. */
const minutesKnown = new Map<number, { day: string; minutes: number }>();

/** The day in New York, and the minutes since its midnight on the clock there. */
export function newYork(now: number): { day: string; minutes: number } {
  const minute = Math.floor(now / 60_000);
  let found = minutesKnown.get(minute);
  if (!found) {
    const p = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, value]));
    found = { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
    if (minutesKnown.size >= 1000) minutesKnown.clear();
    minutesKnown.set(minute, found);
  }
  return { ...found };
}

export const OPENS = 9 * 60 + 30;
export const closesAt = (day: string) => EARLY[day] ?? (isHalfDay(day) ? 13 : 16) * 60;

/** Whether regular trading is on. */
export function isOpen(now: number): boolean {
  const { day, minutes } = newYork(now);
  return isSession(day) && minutes >= OPENS && minutes < closesAt(day);
}

export function sessionBefore(day: string): string {
  let d = plus(day, -1);
  while (!isSession(d)) d = plus(d, -1);
  return d;
}

export function sessionAfter(day: string): string {
  let d = plus(day, 1);
  while (!isSession(d)) d = plus(d, 1);
  return d;
}

/** The latest session that had been over for `settle` minutes. */
export function lastClosedSession(now: number, settle = 0): string {
  const { day, minutes } = newYork(now);
  return isSession(day) && minutes >= closesAt(day) + settle ? day : sessionBefore(day);
}

/** The moment a session's trading begins, in ms. */
export const openedAt = (day: string) => closedAt(day) - (closesAt(day) - OPENS) * 60_000;

/** The moment a session's trading ends, in ms. */
export function closedAt(day: string): number {
  // New York is four or five hours behind UTC: try the first, and correct by what the clock there says.
  const guess = at(day) + (closesAt(day) + 4 * 60) * 60_000;
  return guess + (closesAt(day) - newYork(guess).minutes) * 60_000;
}

/** The moment a day begins in New York, in ms: four or five hours after it does in UTC. */
export function beginsAt(day: string): number {
  const early = at(day) + 4 * 3_600_000;
  return newYork(early).day === day ? early : early + 3_600_000;
}
