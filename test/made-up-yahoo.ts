// A stand-in for Yahoo with made-up stocks, for evenings in a row: it answers the same addresses in the same form, so
// that all between the network and the store is tried. What is wrong with it is set by the test.
import type { SparkAnswer } from "../src/shared/spark.ts";
import type { BesideAnswer } from "../src/shared/beside.ts";
import { sessionBefore } from "../src/shared/calendar.ts";
import type { Bar, Split } from "../src/shared/types.ts";
import type { ChartAnswer } from "../src/shared/yahoo-chart.ts";

/** Weekdays that were or will be sessions, up to the last evening that a test makes. */
export const DAYS = ["2026-12-23"];
while (DAYS.length < 110) DAYS.unshift(sessionBefore(DAYS[0]!));

/** Trading begins at 14:30 or 13:30 in UTC; this is within the day in both. */
const seconds = (day: string) => Date.parse(`${day}T15:00:00Z`) / 1000;
/** When an evening begins. */
export const eveningOf = (day: string) => Date.parse(`${day}T22:30:00Z`);

export interface MadeUp {
  /** As traded, without any split. */
  bars: Bar[];
  /** `known`: the day from whose evening on Yahoo has heard of it. */
  splits: (Split & { known: string; /** From when on it's listed, where that's later: the old prices are on the new shares before. */ listed?: string })[];
}

type Instead = (kind: "month" | "whole" | "five" | "other", symbols: readonly string[]) => Response | undefined;

/** Stocks that move by a pattern of their own. */
function madeUp(count: number) {
  const names = Array.from({ length: count }, (_, i) => `M${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}`);
  const stocks = new Map(names.map((symbol, n): [string, MadeUp] => [symbol, { splits: [], bars: DAYS.map((time, i) => {
    const close = 20 + n + ((i * (n + 3)) % 17) / 10;
    return { time, open: close - 0.2, high: close + 0.5, low: close - 0.5, close, volume: 100_000 + 1000 * n + 10 * i };
  }) }]));
  return { names, stocks };
}

/** Up to five stocks beside another, on its days. */
const beside = (stocks: readonly { symbol: string; bars: readonly Bar[] }[], lost: ReadonlySet<string>): BesideAnswer => ({ chart: { result: [{
  timestamp: DAYS.map(seconds), comparisons: stocks.slice(0, 5).map(({ symbol, bars }) => {
    const of = (key: "open" | "high" | "low" | "close") => DAYS.map((day) => (lost.has(day) ? null : bars.find((b) => b.time === day)?.[key] ?? null));
    return { symbol, open: of("open"), high: of("high"), low: of("low"), close: of("close") };
  }),
}] } });

/** A stock's own answer, `range` of its days. `early`: the volume that isn't the whole day's, where the latest close is only in the head. */
function chart({ bars, splits }: { bars: Bar[]; splits: Split[] }, range: string | null, lost: ReadonlySet<string>, early?: number): ChartAnswer {
  const some = range === "1d" ? bars.slice(-1) : bars, last = bars.at(-1)!, before = bars.at(-2);
  const head = early === undefined ? {} : { regularMarketPrice: last.close, regularMarketTime: seconds(last.time) };
  const given = (b: Bar) => (early === undefined || b !== last ? b : { ...b, close: null, volume: early });
  const of = (key: "open" | "high" | "low" | "close" | "volume") => some.map((b) => (lost.has(b.time) ? null : given(b)[key]));
  return { chart: { result: [{
    meta: { exchangeTimezoneName: "America/New_York", firstTradeDate: seconds(DAYS[0]!), chartPreviousClose: before?.close ?? null, ...head },
    timestamp: some.map((b) => seconds(b.time)),
    events: { splits: Object.fromEntries(splits.map((s) => [s.date, { date: seconds(s.date), numerator: s.ratio, denominator: 1 }])) },
    indicators: { quote: [{ open: of("open"), high: of("high"), low: of("low"), close: of("close"), volume: of("volume") }] },
  }] } };
}

/** What is asked of Yahoo and what it does wrong. */
export function madeUpYahoo(count: number) {
  const { names, stocks } = madeUp(count);
  const state = {
    names, stocks, now: DAYS.at(-1)!,
    /** Days listed without any price. */
    lost: new Set<string>(),
    /** Gives an address its own answer; undefined for the usual one. */
    instead: undefined as Instead | undefined,
    /** Changes a stock's latest day in the short answer alone. */
    short: new Map<string, Partial<Record<"high" | "low" | "volume" | "close", number | null>>>(),
    /** Stocks whose latest close is only in the head of their own answer, and the volume that then stands beside it. */
    provisional: new Map<string, number>(),
    asked: { month: 0, five: 0, whole: [] as string[], other: 0 },
  };

  /** As Yahoo has a stock now: on today's shares, by the splits that it has heard of. */
  function whole(symbol: string): { bars: Bar[]; splits: Split[] } {
    const { bars, splits } = stocks.get(symbol)!, heard = splits.filter((s) => s.known <= state.now);
    return {
      splits: heard.filter((s) => (s.listed ?? s.known) <= state.now).map(({ date, ratio }) => ({ date, ratio })),
      bars: bars.filter((b) => b.time <= state.now).map((b) => {
        // A day after the split is traded on the new shares already.
        const by = heard.filter((s) => s.date > b.time).reduce((all, s) => all * s.ratio, 1), price = (x: number) => Math.round((x / by) * 10_000) / 10_000;
        return { time: b.time, open: price(b.open), high: price(b.high), low: price(b.low), close: price(b.close), volume: Math.round(b.volume * by) };
      }),
    };
  }

  function spark(symbols: readonly string[], range: string | null): SparkAnswer {
    return { spark: { result: symbols.filter((s) => stocks.has(s)).map((symbol) => {
      const { bars } = whole(symbol), last = { ...bars.at(-1)!, ...state.short.get(symbol) }, some = [...bars.slice(range === "1d" ? -1 : -21, -1), last];
      return { symbol, response: [{
        meta: { regularMarketDayHigh: last.high, regularMarketDayLow: last.low, regularMarketVolume: last.volume, regularMarketTime: seconds(last.time), chartPreviousClose: bars.at(-2)!.close },
        timestamp: some.map((b) => seconds(b.time)), indicators: { quote: [{ close: some.map((b) => (state.lost.has(b.time) ? null : b.close)) }] },
      }] };
    }) } };
  }

  /** In place of `fetch`. */
  function answer(address: string | URL | Request): Promise<Response> {
    const url = new URL(address instanceof Request ? address.url : address), range = url.searchParams.get("range");
    const others = url.searchParams.get("comparisons");
    const isShort = url.pathname.endsWith("/spark"), symbols = isShort ? url.searchParams.get("symbols")!.split(",") : others?.split(",") ?? [url.pathname.split("/").at(-1)!];
    const kind = isShort && range === "1mo" ? "month" : others !== null ? "five" : !isShort && range === "5y" ? "whole" : "other";
    if (kind === "whole") state.asked.whole.push(symbols[0]!);
    else state.asked[kind]++;
    return Promise.resolve(state.instead?.(kind, symbols) ?? Response.json(isShort ? spark(symbols, range) : kind === "five" ? beside(symbols.filter((s) => stocks.has(s)).map((symbol) => ({ symbol, ...whole(symbol) })), state.lost) : chart(whole(symbols[0]!), range, state.lost, state.provisional.get(symbols[0]!))));
  }

  return Object.assign(state, { whole, answer });
}
