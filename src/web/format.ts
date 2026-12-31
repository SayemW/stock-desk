import { eastern } from "../shared/eastern.ts";

const large = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const price = (x: number) => (Math.abs(x) >= 10_000 ? large.format(x) : x.toFixed(Math.abs(x) < 1 ? 4 : 2));
/** The chart's axis written like every other price: with four places for a stock under a dollar. */
export const axisFormat = (latest: number) => ({ type: "custom" as const, formatter: price, minMove: latest < 1 ? 0.0001 : 0.01 });
/** A change in price, with as many places as a price like `from` has. */
export const moved = (change: number, from: number) =>
  `${change > 0 ? "+" : ""}${Math.abs(change) < 1 ? change.toFixed(from < 1 ? 4 : 2) : price(change)}`;
const roundsToZero = (x: number) => Math.abs(x) < 0.05;
export const signed = (x: number | null) => (x === null ? "—" : roundsToZero(x) ? "0.0%" : `${x > 0 ? "+" : ""}${x.toFixed(Math.abs(x) >= 100 ? 0 : 1)}%`);
export const direction = (x: number | null) => (x === null || roundsToZero(x) ? "" : x > 0 ? "up" : "down");

export function amount(x: number): string {
  for (const [size, letter] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (Math.abs(x) >= size) return `${(x / size).toFixed(Math.abs(x) >= size * 100 ? 0 : 1)}${letter}`;
  }
  return String(Math.round(x));
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
export const month = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

/** An element with text and attributes; text is never read as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", attributes: Record<string, string> = {}) {
  const node = document.createElement(tag);
  node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

/** One for all: making it takes far longer than writing a day with it, and opening a stock needs twenty to thirty. */
const days = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const dayText = (day: string) => days.format(new Date(`${day}T00:00:00Z`));
/** The same without the year. */
export const shortDay = (day: string) => dayText(day).slice(0, -5);

const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" });
/** Of what the clock in New York shows, in seconds as if it were UTC, as the charts within the day have it. */
export const minutesOf = (time: number) => Math.floor((time % 86_400) / 60);
/** "Tue 22 Dec, 10:35 AM ET", from the same. */
export const momentText = (time: number) =>
  `${weekday.format(time * 1000)} ${shortDay(new Date(time * 1000).toISOString().slice(0, 10))}, ${eastern(minutesOf(time))}`;
