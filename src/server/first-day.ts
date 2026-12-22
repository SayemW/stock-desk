// A split's first day: Yahoo's older prices are still on the old shares, and nothing lists it yet.
import { newYork } from "../shared/calendar.ts";
import type { IntradayBar } from "../shared/intraday.ts";
import { splitSince } from "../shared/live.ts";
import type { DayAnswer } from "./live.ts";
import { HOST, type Patient } from "./patient.ts";
import { parseChart, yahooName } from "./yahoo.ts";

/** An overnight move at least this large may be a split; the smallest is 5:4. */
const JUMP = 1.2;

export const dayOf = (bar: IntradayBar) => newYork(bar.at * 1000).day;

/** How many old shares make a new one on this day, by the close before that Yahoo gives for it; 1 if as many. */
async function splitOn({ ask }: Patient, symbol: string, day: string): Promise<number> {
  let stored: number | undefined;
  let previousClose: number | null | undefined;
  // With `events`, so that it's never the live price's own request, whose answer goes elsewhere.
  const days = (range: string) => `${HOST}/chart/${encodeURIComponent(yahooName(symbol))}?range=${range}&interval=1d&events=split`;
  await Promise.all([
    ask(days("5d"), (answer) => (stored = parseChart(symbol, answer as DayAnswer).bars.findLast((b) => b.time < day)?.close)),
    ask(days("1d"), (answer) => (previousClose = (answer as DayAnswer).chart.result?.[0]?.meta.chartPreviousClose)),
  ]);
  return stored && previousClose ? splitSince(stored, previousClose) : 1;
}

/** The same bars with those before the latest day on that day's shares, and by how much their prices changed. */
export async function onLatestShares(client: Patient, symbol: string, bars: IntradayBar[]): Promise<{ bars: IntradayBar[]; ratio: number }> {
  const day = bars.length ? dayOf(bars.at(-1)!) : "";
  const first = bars.findLastIndex((b) => dayOf(b) !== day) + 1;
  const move = first > 0 ? bars[first]!.open / bars[first - 1]!.close : 1;
  if (Math.max(move, 1 / move) < JUMP) return { bars, ratio: 1 };
  const ratio = await splitOn(client, symbol, day);
  if (ratio === 1) return { bars, ratio };
  return { ratio, bars: bars.map((b, i) => i >= first ? b : {
    at: b.at, open: b.open * ratio, high: b.high * ratio, low: b.low * ratio, close: b.close * ratio, volume: Math.round(b.volume / ratio),
  }) };
}
