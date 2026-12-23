// A split's first day: Yahoo's older prices are still on the old shares, and nothing lists it yet.
import { newYork } from "../shared/calendar.ts";
import type { Intraday, IntradayBar } from "../shared/intraday.ts";
import { splitSince } from "../shared/live.ts";
import type { DayAnswer } from "../shared/live-prices.ts";
import { HOST, type Patient } from "./patient.ts";
import { parseChart, yahooName } from "./yahoo.ts";

/** An overnight move at least this large may be a split; the smallest is 5:4. */
const JUMP = 1.2;

export const dayOf = (bar: IntradayBar) => newYork(bar.at * 1000).day;

/** How many old shares make a new one on this day, by the close before that Yahoo gives for it: 1 if as many, null if Yahoo didn't say. */
async function splitOn({ ask }: Patient, symbol: string, day: string): Promise<number | null> {
  let stored: number | undefined;
  let previousClose: number | null | undefined;
  // With `events`, so that it's never the live price's own request, whose answer goes elsewhere.
  const days = (range: string) => `${HOST}/chart/${encodeURIComponent(yahooName(symbol))}?range=${range}&interval=1d&events=split`;
  await Promise.all([
    ask(days("5d"), (answer) => (stored = parseChart(symbol, answer as DayAnswer).bars.findLast((b) => b.time < day)?.close)),
    ask(days("1d"), (answer) => (previousClose = (answer as DayAnswer).chart.result?.[0]?.meta.chartPreviousClose)),
  ]);
  return stored && previousClose ? splitSince(stored, previousClose) : null;
}

/** The ratio of a split on the bars' latest day that the ones before it don't have: 1 for none, null if that can't be told now. */
export function missedSplit(client: Patient, symbol: string, bars: readonly IntradayBar[]): Promise<number | null> {
  const day = dayOf(bars.at(-1)!);
  const first = bars.findLastIndex((b) => dayOf(b) !== day) + 1;
  const move = first > 0 ? bars[first]!.open / bars[first - 1]!.close : 1;
  return Math.max(move, 1 / move) < JUMP ? Promise.resolve(1) : splitOn(client, symbol, day);
}

/** Prices with everything before `day` on that day's shares. */
export function afterSplit(prices: Intraday, day: string, ratio: number): Intraday {
  const { bars, previousClose } = prices;
  return { ...prices, previousClose: previousClose && previousClose * ratio, bars: bars.map((b) => dayOf(b) >= day ? b : {
    at: b.at, open: b.open * ratio, high: b.high * ratio, low: b.low * ratio, close: b.close * ratio, volume: Math.round(b.volume / ratio),
  }) };
}
