// Prices while the market trades: what the server answers, and how they join the daily bars.
import { closesAt, isSession, newYork, OPENS, sessionBefore } from "./calendar.ts";
import { fullDayValues, type Before, type WholeDay } from "./full-day.ts";
import { officialKey, type Value } from "./measure-types.ts";
import type { Outside } from "./outside-hours.ts";
import type { Bar, History } from "./types.ts";
import { ODD } from "./volume.ts";

export interface LiveQuote {
  price: number;
  /** Percent from the close before; null when that isn't known. */
  change: number | null;
  /** When it traded, in ms. */
  at: number;
  /** Today from open to close; only once it's over. */
  whole?: WholeDay;
  /** Today so far, until then. */
  soFar?: Omit<WholeDay, "close">;
  /** The price came by a trade from the stream, and not with an answer; only in the page. */
  traded?: true;
}

/** "after" is the evening of a trading day, once closing prices are final. */
export type Phase = "open" | "after" | "closed";

export interface LiveAnswer {
  /** Ask so many times less often: the calls of the day are running out. */
  slower?: number;
  phase: Phase;
  /** Only stocks that have traded today. */
  quotes: Record<string, LiveQuote>;
  /** Today's bar so far for the stock on the chart. */
  today: Today | null;
  /** Why it isn't known whether that stock has traded today, as Yahoo couldn't be asked: its refusal's number, "no answer" or "busy". */
  late?: string;
  /** Its price after the close or before the open, where there is one. */
  outside?: Outside;
  /** The same of the other stocks asked for, those that have one. */
  outsides?: Outside[];
}

/** The most symbols in one request, the stock on the chart included. */
export const MOST_LIVE = 80;

/**
 * Minutes after the close by which the closing auction has printed everywhere: Yahoo has it from some 15 on, for a third of the stocks
 * with another close, and one of 199 came as late as 20 (28 December 2026). The evening's round begins its last asking at 20, as people
 * wait for it; nobody waits for the last look here.
 */
export const SETTLE = 25;

export function phaseAt(now: number): Phase {
  const { day, minutes } = newYork(now);
  if (!isSession(day) || minutes < OPENS) return "closed";
  return minutes < closesAt(day) + SETTLE ? "open" : "after";
}

/**
 * Whether a trade from the stream stays over an answer of the same second. It mostly is the newer of the two, as an answer
 * is some seconds old when it comes, and Yahoo dates all trades of the first 15 seconds or so with the opening second.
 * In the last second before the close and after it the answer is right: it has the closing price.
 */
export function tradeLeads(at: number): boolean {
  const { day, minutes } = newYork(at + 1000);
  return phaseAt(at) === "open" && minutes < closesAt(day);
}

/** Whether a price is later than what was known at that time. */
export const isLater = ({ at, traded }: LiveQuote, than: number) => at > than || (at === than && !!traded && tradeLeads(at));

/** When today's closing prices became final, in ms. Only means something in the "after" phase. */
export function settledAt(now: number): number {
  const { day, minutes } = newYork(now);
  return Math.floor(now / 60_000 - (minutes - closesAt(day) - SETTLE)) * 60_000;
}

/** Today so far, as of `at` in ms. `previousClose` is on today's share count, also where a split has just taken effect. */
export interface Today { symbol: string; bar: Bar; previousClose: number | null; at: number }

/**
 * How many old shares make a new one, where the close before that Yahoo gives today is a split away
 * from the one in the history; 1 where it isn't. Yahoo's older bars can miss a split for its first day.
 */
export function splitSince(stored: number, previousClose: number): number {
  const ratio = previousClose / stored;
  const size = Math.max(ratio, 1 / ratio);
  // 5:4, 4:3, 3:2 and 5:2, or a whole number of shares. Anything else is no split, but another price, unless it's well above ours.
  const whole = [1.25, 4 / 3, 1.5, 2.5, Math.max(2, Math.round(size))].find((n) => Math.abs(size / n - 1) < 0.01);
  if (!whole) return ratio >= ODD ? ratio : 1;
  return ratio > 1 ? whole : 1 / whole;
}

/** The bars before today on today's share count. */
function onTodaysShares(bars: Bar[], previousClose: number | null): Bar[] {
  const last = bars.at(-1);
  const ratio = last && previousClose ? splitSince(last.close, previousClose) : 1;
  if (ratio === 1) return bars;
  return bars.map((b) => ({
    ...b, open: b.open * ratio, high: b.high * ratio, low: b.low * ratio, close: b.close * ratio, volume: b.volume < 0 ? b.volume : b.volume / ratio,
    ...(b.closeBefore && { closeBefore: b.closeBefore * ratio }),
  }));
}

/** An opening price that's known stays, and of two volumes of a day that's over the larger: in the evening it mostly grows, and either can be the newer one. */
function keeping(day: Bar, had: Bar | undefined): Bar {
  if (had?.time !== day.time) return day;
  const volume = had.partial || day.partial ? day.volume : Math.max(day.volume, had.volume);
  return { ...day, volume, open: Number.isNaN(day.open) ? had.open : day.open };
}

/** Whether Yahoo can still have the open of the session before for today's: until some 15 minutes after the bell, for all stocks of the New York Stock Exchange. */
export const isEarly = (at: number) => newYork(at).minutes < OPENS + 20;

/**
 * `bars` with the opening price of a day still trading only where it can be its own, by what was known `at` a time. Early on it isn't where
 * it's that of the session before, to half a cent, or outside the day's range, as one on the shares of before a split. Later a few cents
 * outside are the range's fault, which then takes it in, as in the evening (`widened` in kept.ts).
 */
export function withOwnOpen(bars: Bar[], at = 0): Bar[] {
  const day = bars.at(-1), before = bars.at(-2);
  if (!day?.partial || Number.isNaN(day.open)) return bars;
  const { open } = day, high = Math.max(day.high, open), low = Math.min(day.low, open), off = Math.max(high / day.high, day.low / low) - 1;
  const isOwn = isEarly(at) ? off < 0.0005 && !(before && Math.abs(open - before.open) < 0.0051) : off < 0.1;
  return bars.with(-1, isOwn ? { ...day, high, low } : { ...day, open: NaN });
}

/**
 * The history with today's bar put in, or as it was if the bar is older than what's there. Null when
 * days between are missing or unfinished, or when a split since it was fetched couldn't be told.
 * A page left open overnight has all of these: load the history again.
 */
export function withToday(history: History, { bar: day, previousClose, at }: Pick<Today, "bar" | "previousClose"> & Partial<Pick<Today, "at">>): History | null {
  const last = history.bars.at(-1);
  const bar = { ...keeping(day, last), ...(previousClose && { closeBefore: previousClose }) };
  if (last && bar.time < last.time) return history;
  // Prices of the evening before may be of other shares: a split since shows only by the close before that Yahoo gives.
  const mayHaveSplit = previousClose === null && !history.symbol.startsWith("^");
  if (mayHaveSplit && newYork(Date.parse(history.fetchedAt)).day < bar.time) return null;
  const before = last?.time === bar.time ? history.bars.slice(0, -1) : history.bars;
  const latest = before.at(-1);
  // Only the close of the session before can be compared with the one Yahoo gives today.
  const follows = !latest || (!latest.partial && latest.time === sessionBefore(bar.time));
  if (!follows) return last?.time === bar.time ? { ...history, bars: withOwnOpen([...before, bar], at) } : null;
  return { ...history, bars: withOwnOpen([...onTodaysShares(before, previousClose), bar], at) };
}

/** The index with its latest price put in; null where `withToday` is. A quote has no volume or opening price. */
export function withPrice(history: History, { price, at }: LiveQuote): History | null {
  const { day: time } = newYork(at);
  const last = history.bars.at(-1);
  const so = last?.time === time ? last : { time, open: price, high: price, low: price, volume: 0 };
  const bar = { ...so, high: Math.max(so.high, price), low: Math.min(so.low, price), close: price, partial: true };
  return withToday(history, { bar, previousClose: null });
}

/** What rises with the price by as much, and what falls with it. */
const ON_EARNINGS = ["priceEarnings", "peVsMarket"];
const WITH_PRICE = ["marketValue", "priceSales", ...ON_EARNINGS, ...ON_EARNINGS.map(officialKey)], AGAINST_PRICE = ["dividendYield"];

/** A stock's values as the server has them, and the days they come from. */
export interface Stored { values: Readonly<Record<string, Value>>; priceDay: string; before?: Before | null }

/**
 * What a stock's stored values become at a later price: the price and its change, and those that follow
 * from the price alone. Those of a whole day, as volume, follow once today is over: until then they are
 * the last full day's, as in the line above the chart. What needs the days between stays.
 */
export function atPrice(stored: Stored, { price, change, day, whole }: Omit<LiveQuote, "at"> & { day: string }): Record<string, Value> {
  const { values, priceDay, before: days } = stored;
  const next: Record<string, Value> = { price, change };
  if (whole && days?.day === sessionBefore(day)) {
    const split = change === null ? 1 : splitSince(days.close, price / (1 + change / 100));
    Object.assign(next, fullDayValues(days, whole, split));
  }
  const before = values.price;
  if (typeof before !== "number" || !before || !price) return next;
  const previousClose = change === null ? null : price / (1 + change / 100);
  const split = previousClose && priceDay === sessionBefore(day) ? splitSince(before, previousClose) : 1;
  const ratio = price / (before * split);
  const put = (id: string, now: (x: number) => number) => {
    const x = values[id];
    if (typeof x === "number") next[id] = now(x);
  };
  for (const id of WITH_PRICE) put(id, (x) => x * ratio);
  for (const id of AGAINST_PRICE) put(id, (x) => x / ratio);
  // Past the year's high or low, the price is the new one.
  put("offHigh", (x) => Math.min(0, (100 + x) * ratio - 100));
  put("aboveLow", (x) => Math.max(0, (100 + x) * ratio - 100));
  return next;
}

/** When the newest of all prices so far traded: answers are about different stocks, and a quiet one doesn't set it back. */
export const newestAt = ({ phase, quotes }: Pick<LiveAnswer, "phase" | "quotes">, before: number) =>
  phase === "closed" ? 0 : Math.max(before, ...Object.values(quotes).map((q) => q.at));
