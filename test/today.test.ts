// What the page knows of a stock's day before it's asked for.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LiveQuote, Today } from "../src/shared/live.ts";
import type { Bar, History } from "../src/shared/types.ts";
import { makeToday } from "../src/web/today.ts";

const TRADING = Date.parse("2026-12-22T17:40:00Z");
const bar = (time: string, close: number): Bar => ({ time, open: close, high: close + 1, low: close - 1, close, volume: 1000 });
const prices = (...bars: Bar[]): History => ({ symbol: "A", bars, splits: [], firstTradeDate: null, fetchedAt: "2026-12-21T22:30:00Z" });
const evening = prices(bar("2026-12-18", 98), bar("2026-12-21", 100));
const quote = (price: number, at = TRADING, more: Partial<LiveQuote> = { soFar: { high: 106, low: 99, volume: 500 } }): LiveQuote => ({ price, change: price - 100, at, ...more });
const seen = (at: number): Today => ({ symbol: "A", at, previousClose: 100, bar: { time: "2026-12-22", open: 101, high: 104, low: 99.5, close: 103, volume: 400, partial: true } });

test("the line above the chart takes the row's price, with the day's high, low and volume", () => {
  const today = makeToday();
  assert.equal(today.withRow(evening), evening, "nothing heard yet");
  today.hear({ today: null, quotes: { A: quote(105) } });
  const { bars } = today.withRow(evening);
  assert.deepEqual(bars.at(-1), { time: "2026-12-22", open: 105, high: 106, low: 99, close: 105, volume: 500, partial: true });
  assert.equal(bars.length, 3);
  // Its opening price isn't known, so there is no bar for the chart.
  assert.equal(today.of("A"), null);
  assert.equal(today.since(evening), null);
});

test("a row's price without the day's high and low, or with days missing before it, changes nothing", () => {
  const today = makeToday();
  today.hear({ today: null, quotes: { A: quote(105, TRADING, {}) } });
  assert.equal(today.withRow(evening), evening);
  today.hear({ today: null, quotes: { A: quote(105) } });
  const older = prices(bar("2026-12-18", 98));
  assert.equal(today.withRow(older), older);
});

test("on a split's first day the days before are put on today's shares", () => {
  const today = makeToday();
  today.hear({ today: null, quotes: { A: { ...quote(51), change: 2, soFar: { high: 52, low: 49, volume: 900 } } } });
  assert.deepEqual(today.withRow(evening).bars.map((b) => b.close), [49, 50, 51]);
});

test("a stock seen before has its bar at once, at the row's price where that is later", () => {
  const today = makeToday();
  today.hear({ today: seen(TRADING), quotes: { A: quote(98, TRADING - 60_000) } });
  assert.equal(today.of("A")!.bar.close, 103, "the row's is from before");
  today.hear({ today: null, quotes: { A: quote(105, TRADING + 60_000) } });
  assert.deepEqual(today.since(evening), { ...seen(TRADING + 60_000), bar: { ...seen(0).bar, high: 106, low: 99, close: 105, volume: 500 } });
  // An answer from another place, from before; and a price from the stream, which says nothing of the day.
  today.hear({ today: seen(TRADING - 5000), quotes: { A: quote(90, TRADING + 90_000, {}) } });
  assert.equal(today.of("A")!.bar.close, 105);
});

test("prices of the night, which have the whole day, aren't taken back to what was seen during it", () => {
  const today = makeToday();
  today.hear({ today: seen(TRADING), quotes: { A: quote(105) } });
  const night = { ...prices(bar("2026-12-21", 100), bar("2026-12-22", 107)), fetchedAt: "2026-12-22T22:30:00Z" };
  assert.equal(today.since(night), null);
  assert.equal(today.withRow(night), night);
});

test("a trade at a new high, and then an answer from just before it: the bar reaches up to the trade", () => {
  // The trade's price with the older answer's day so far, as `newestOf` hands them on.
  const now = { A: quote(108, TRADING + 60_000) }, first = makeToday(), again = makeToday();
  first.hear({ today: null, quotes: now });
  assert.deepEqual(first.withRow(evening).bars.at(-1), { time: "2026-12-22", open: 108, high: 108, low: 99, close: 108, volume: 500, partial: true });
  again.hear({ today: seen(TRADING), quotes: now });
  assert.deepEqual([again.of("A")!.bar.high, again.of("A")!.bar.close], [108, 108]);
  again.hear({ today: null, quotes: { A: quote(97, TRADING + 90_000) } });
  assert.deepEqual([again.of("A")!.bar.low, again.of("A")!.bar.close], [97, 97]);
});
