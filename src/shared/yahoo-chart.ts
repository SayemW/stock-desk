// Reads Yahoo's answer about daily prices: on the server, and in the page where a function only hands it on.
import { isOfRange } from "./day-range.ts";
import { sessionBefore } from "./calendar.ts";
import { NOT_SPLITS } from "./corrections.ts";
import type { Bar, History, Split } from "./types.ts";
import { ODD } from "./volume.ts";

/** Yahoo's answer about daily prices. */
export interface ChartAnswer {
  chart: {
    result?: {
      meta: {
        exchangeTimezoneName: string;
        firstTradeDate?: number | null;
        /** The close before the first day asked for; right only where that is the latest day. */
        chartPreviousClose?: number | null;
        /** The latest price of regular trading, and its time in seconds: after the close, that day's close. */
        regularMarketPrice?: number;
        regularMarketTime?: number;
        /** The volume so far, and for some hours after the close that of soon after it. */
        regularMarketVolume?: number;
        /** Today's session, or the last one, in seconds. */
        currentTradingPeriod?: { regular?: { end: number } };
      };
      timestamp?: number[];
      events?: {
        splits?: Record<string, { date: number; numerator: number; denominator: number }>;
        dividends?: Record<string, { date: number; amount: number }>;
      };
      indicators: { quote: Record<"open" | "high" | "low" | "close" | "volume", (number | null)[]>[] };
    }[];
  };
}

interface Ratio { numerator: number; denominator: number }
type Result = NonNullable<ChartAnswer["chart"]["result"]>[number];

/**
 * Yahoo also lists spin-offs as splits, as ratios like 1253:1000, though the share count stays.
 * Real splits reduce to small numbers: 4:1, 3:2, 21:20, 1:8. A reverse one can be of odd shares, as 1:3.737367, and no spin-off
 * makes so few of many. What else is listed as one is in `NOT_SPLITS`.
 */
const isOdd = ({ numerator, denominator }: Ratio): boolean => {
  let a = numerator, b = denominator;
  while (b > 1e-6) [a, b] = [b, a % b];
  return Math.min(numerator, denominator) / a > 20 + 1e-6;
};
const isShareSplit = (symbol: string, s: Ratio & { date: string }): boolean =>
  (s.denominator / s.numerator >= ODD || !isOdd(s)) && !NOT_SPLITS.some((not) => not.symbol === symbol && not.date === s.date);

/** What Yahoo lists as splits, by the day in the exchange's time. */
const listedIn = (result: Result, day = dayIn(result)): (Ratio & { date: string })[] => Object.values(result.events?.splits ?? {}).map((s) => ({ ...s, date: day(s.date) }));

/** The listed splits that aren't of small numbers, as Yahoo gives them, and whether each counts. */
export function oddOnes(symbol: string, { chart }: ChartAnswer): (Ratio & { date: string; counts: boolean })[] {
  const [result] = chart.result ?? [];
  return result ? listedIn(result).filter(isOdd).map((s) => ({ ...s, counts: isShareSplit(symbol, s) })) : [];
}

/**
 * Yahoo cuts a split of odd shares to three digits, 1:3.737367 to 267:1000, some hours after its first day, and has all older
 * prices by that. Two ratios so near to each other are the same split, and two closes the same close.
 */
export const isNearly = (one: number, other: number) => Math.abs(one / other - 1) < 0.02;

/** Yahoo lists a split twice now and then, on two days next to each other. The later one is the day of trading. */
export function eachOnce(splits: Split[]): Split[] {
  const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return splits.filter((s, i) => {
    const next = splits[i + 1];
    return !next || !isNearly(next.ratio, s.ratio) || days(s.date, next.date) > 7;
  });
}

/**
 * The closes as they are, but for the latest day. For some hours of the evening Yahoo leaves out the close
 * there, and has it only in the answer's head, with the time of that day. The volume beside it isn't the day's then, but
 * what the head had soon after the close, up to 14% too low.
 */
function closesOf({ meta, timestamp = [], indicators }: Result, day: (seconds: number) => string): (number | null)[] {
  const { close, high, low } = indicators.quote[0]!, last = timestamp.length - 1;
  const { regularMarketPrice: price, regularMarketTime: at } = meta, most = high[last], least = low[last];
  if (close[last] != null || price == null || at == null || most == null || least == null) return close;
  return isOfRange(price, most, least) && day(at) === day(timestamp[last]!) ? close.with(last, price) : close;
}

export const dayIn = ({ meta }: Result) => {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: meta.exchangeTimezoneName });
  return (seconds: number) => format.format(seconds * 1000);
};

/** The latest day where the answer lists it without a price, as Yahoo did for the S&P 500 in the night of 22 December 2026. */
export function emptyDay(answer: ChartAnswer): string | null {
  const result = answer.chart.result?.[0], last = result?.timestamp?.at(-1);
  if (!result || last === undefined) return null;
  const day = dayIn(result);
  return closesOf(result, day).at(-1) == null ? day(last) : null;
}

/** Yahoo's close of the day before is rounded another way in the head: to a cent, or to a hundredth of one. */
export const isSame = (one: number, other: number) => Math.abs(one - other) <= Math.max(0.0051, 0.0005 * other);

/**
 * `all` with its missing latest `day` from the answer for that one day. The close before it, there on the new day's
 * shares, has to be the one that `all` ends with. Where it differs, a day may be missing between, unless `all` ends on
 * the session before and the new day `isFar` from it: whether that is a split is for others to say, and tomorrow Yahoo can't.
 * An index has no splits, and Yahoo gives some of them the close of another day there, so for them the session before is enough.
 */
export function withDay(all: History, day: string, one: ChartAnswer, isFar: (bars: readonly Bar[]) => boolean): History {
  const result = one.chart.result?.[0], last = all.bars.at(-1), before = result?.meta.chartPreviousClose;
  if (!result?.timestamp || !last || last.time >= day) return all;
  const bar = parseChart(all.symbol, one).bars.at(-1);
  if (bar?.time !== day || bar.partial) return all;
  const bars = [...all.bars, bar], isNext = last.time === sessionBefore(day);
  const isRight = all.symbol.startsWith("^") ? isNext : before != null && (isSame(before, last.close) || (isNext && isFar(bars)));
  return isRight ? { ...all, bars } : all;
}

/**
 * Says of the latest day that it's still trading. Where its close `isHeads`, the volume beside it can be lower than one that
 * was `stored` of that same day before: then that one stays.
 */
function markLast(bars: ReadonlyMap<string, Bar>, { meta, timestamp = [] }: Result, { day, now, isHeads, stored }: { day: (seconds: number) => string; now: number; isHeads: boolean; stored: readonly Bar[] }): void {
  const end = meta.currentTradingPeriod?.regular?.end, today = end && now < end * 1000 ? bars.get(day(end)) : undefined;
  if (today) today.partial = true;
  const last = isHeads ? bars.get(day(timestamp.at(-1)!)) : undefined, before = last && stored.findLast((b) => b.time === last.time);
  if (before && !last.partial && !before.partial && isSame(before.close, last.close)) last.volume = Math.max(last.volume, before.volume);
}

/** `stored`: what there was of it before, where there is any. */
export function parseChart(symbol: string, answer: ChartAnswer, now = Date.now(), stored: readonly Bar[] = []): History {
  const result = answer.chart.result?.[0];
  if (!result?.timestamp) throw new Error(`No prices for ${symbol}`);
  const day = dayIn(result);
  const quote = result.indicators.quote[0]!, closes = closesOf(result, day);
  const bars = new Map<string, Bar>();
  result.timestamp.forEach((t, i) => {
    const open = quote.open[i], high = quote.high[i], low = quote.low[i], close = closes[i];
    if (open == null || high == null || low == null || close == null) return;
    const round = (x: number) => Math.round(x * 10_000) / 10_000;
    const time = day(t);
    // A close from the head was a price of the day, so the range takes it in.
    const isHeads = quote.close[i] == null, top = isHeads ? Math.max(high, close) : high, bottom = isHeads ? Math.min(low, close) : low;
    bars.set(time, {
      time, open: round(open), high: round(top), low: round(bottom), close: round(close), volume: quote.volume[i] ?? 0,
    });
  });
  markLast(bars, result, { day, now, isHeads: closes !== quote.close, stored });
  const splits = eachOnce(listedIn(result, day)
    .filter((s) => isShareSplit(symbol, s))
    .map((s) => ({ date: s.date, ratio: s.numerator / s.denominator }))
    .sort((a, b) => a.date.localeCompare(b.date)));
  const dividends = Object.values(result.events?.dividends ?? {})
    .map((d) => ({ date: day(d.date), amount: d.amount }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    symbol,
    dividends,
    bars: [...bars.values()],
    splits,
    firstTradeDate: result.meta.firstTradeDate != null ? day(result.meta.firstTradeDate) : null,
    fetchedAt: new Date().toISOString(),
  };
}
