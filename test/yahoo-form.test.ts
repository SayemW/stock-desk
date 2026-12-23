import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar, History } from "../src/shared/types.ts";
import type { ChartAnswer } from "../src/shared/yahoo-chart.ts";
import { onDailyShares, type Intraday } from "../src/shared/intraday.ts";
import { readHistory, readYahoo } from "../src/web/yahoo-form.ts";

const DAY = 86_400_000, START = Date.parse("2026-06-01T13:30:00Z");
/** Weekdays from June 2026 on. */
const days = Array.from({ length: 140 }, (_, i) => START + i * DAY).filter((time) => new Date(time).getUTCDay() % 6);
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const chart = (times: number[], closes: number[], more: Partial<NonNullable<ChartAnswer["chart"]["result"]>[0]> = {}): ChartAnswer => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "America/New_York", firstTradeDate: START / 1000, chartPreviousClose: 9 },
  timestamp: times.map((time) => time / 1000), indicators: { quote: [{ open: closes, high: closes, low: closes, close: closes, volume: closes.map(() => 1000) }] }, ...more,
}] } });
const bar = (time: number, close: number): Bar => ({ time: iso(time), open: close, high: close, low: close, close, volume: 1000 });

test("the days before those of the file are put on its shares, though Yahoo doesn't have the split", () => {
  const from = days.length - 40, split = days.length - 10, prices = days.map((_, i) => (i < split ? 10 : 100));
  // The home server found the split of 1:10, so that its file has 100 all along.
  const file: History = { symbol: "AAA", bars: days.slice(from).map((time) => bar(time, 100)), splits: [{ date: iso(days[split]!), ratio: 0.1 }], firstTradeDate: null, fetchedAt: "", older: true };
  const { bars, splits, older } = readHistory("AAA", chart(days, prices), file);
  assert.deepEqual([bars.length, older, splits], [days.length, undefined, file.splits]);
  assert.ok(bars.every(({ close }) => close === 100));
  assert.deepEqual([bars[0]!.volume, bars.at(-1)!.volume], [100, 1000]);
});

test("without a file Yahoo's own days and splits are read", () => {
  const found = readHistory("AAA", chart(days.slice(0, 3), [1, 2, 3]), null);
  assert.deepEqual([found.bars.map((b) => b.close), found.firstTradeDate], [[1, 2, 3], "2026-06-01"]);
});

const minute = (time: string, close: number) => ({ at: Date.parse(time) / 1000, open: close, high: close, low: close, close, volume: 500 });

test("minutes from the time asked for on, by their address", async () => {
  const at = ["2026-12-21T15:00:00Z", "2026-12-21T15:05:00Z", "2026-12-21T15:07:00Z"].map(Date.parse);
  const found = await readYahoo(new URL(`https://desk.example/api/intraday/BRK.B?every=5&since=${at[1]! / 1000}`), chart(at, [1, 2, 3])) as Intraday;
  assert.deepEqual([found.symbol, found.every, found.previousClose, found.bars.map((b) => [b.at, b.open, b.close])], ["BRK.B", 5, 9, [[at[1]! / 1000, 2, 3]]]);
});

test("on a split's first day the minutes before it go by the daily prices", () => {
  const prices: Intraday = { symbol: "AAA", every: 5, previousClose: 1000, fetchedAt: "", bars: [minute("2026-12-21T20:55:00Z", 1000), minute("2026-12-22T14:30:00Z", 101)] };
  const daily = (before: number) => [bar(Date.parse("2026-12-21"), before), bar(Date.parse("2026-12-22"), 101)];
  const mended = onDailyShares(prices, daily(100));
  assert.deepEqual([mended.bars.map((b) => [b.close, b.volume]), mended.previousClose], [[[100, 5000], [101, 500]], 100]);
  assert.equal(onDailyShares(prices, daily(1003)), prices);
  assert.equal(onDailyShares(prices, []), prices);
});
