// What the page knows of a stock's day before it's asked for.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withToday, type LiveQuote, type Today } from "../src/shared/live.ts";
import type { Bar, History } from "../src/shared/types.ts";
import { makeToday } from "../src/web/today.ts";

const TRADING = Date.parse("2026-12-22T17:40:00Z");
const bar = (time: string, close: number): Bar => ({ time, open: close, high: close + 1, low: close - 1, close, volume: 1000 });
const prices = (...bars: Bar[]): History => ({ symbol: "A", bars, splits: [], firstTradeDate: null, fetchedAt: "2026-12-21T22:30:00Z" });
const evening = prices(bar("2026-12-18", 98), bar("2026-12-21", 100));
const quote = (price: number, at = TRADING, more: Partial<LiveQuote> = { soFar: { high: 106, low: 99, volume: 500 } }): LiveQuote => ({ price, change: price - 100, at, ...more });
const seen = (at: number): Today => ({ symbol: "A", at, previousClose: 100, bar: { time: "2026-12-22", open: 101, high: 104, low: 99.5, close: 103, volume: 400, partial: true } });

/** The prices as a stock is opened with them. */
function shown(today: ReturnType<typeof makeToday>, history: History): History {
  const day = today.since(history);
  return (day && withToday(history, day)) ?? history;
}

test("a stock opened from a row ends on today, with the row's price, high, low and volume, and no opening price", () => {
  const today = makeToday();
  assert.equal(shown(today, evening), evening, "nothing heard yet");
  today.hear({ today: null, quotes: { A: quote(105) } });
  const { bars } = shown(today, evening);
  assert.deepEqual(bars.at(-1), { time: "2026-12-22", open: NaN, high: 106, low: 99, close: 105, volume: 500, partial: true, closeBefore: 100 });
  assert.equal(bars.length, 3);
  // The stock's own answer has it, and then it stays, also where the row's price is later.
  today.hear({ today: seen(TRADING + 1000), quotes: {} });
  assert.equal(shown(today, evening).bars.at(-1)!.open, 101);
  today.hear({ today: null, quotes: { A: quote(105.5, TRADING + 5000) } });
  assert.deepEqual([shown(today, evening).bars.at(-1)!.open, shown(today, evening).bars.at(-1)!.close], [101, 105.5]);
});

test("a row's day over prices that have it already takes their opening price, and one of a later day than was seen counts", () => {
  const today = makeToday(), midday = { ...prices(bar("2026-12-21", 100), { ...bar("2026-12-22", 104), partial: true }), fetchedAt: "2026-12-22T17:00:00Z" };
  today.hear({ today: null, quotes: { A: quote(105) } });
  assert.deepEqual(shown(today, midday).bars.at(-1), { time: "2026-12-22", open: 104, high: 106, low: 99, close: 105, volume: 500, partial: true, closeBefore: 100 });
  today.hear({ today: seen(TRADING), quotes: { A: quote(107, TRADING + 86_400_000) } });
  assert.deepEqual([today.of("A")!.bar.time, today.of("A")!.bar.open], ["2026-12-23", NaN]);
});

test("a row's price without the day's high and low, or with days missing before it, changes nothing", () => {
  const today = makeToday();
  today.hear({ today: null, quotes: { A: quote(105, TRADING, {}) } });
  assert.equal(shown(today, evening), evening);
  today.hear({ today: null, quotes: { A: quote(105) } });
  const older = prices(bar("2026-12-18", 98));
  assert.equal(shown(today, older), older);
});

test("on a split's first day the days before are put on today's shares", () => {
  const today = makeToday();
  today.hear({ today: null, quotes: { A: { ...quote(51), change: 2, soFar: { high: 52, low: 49, volume: 900 } } } });
  assert.deepEqual(shown(today, evening).bars.map((b) => b.close), [49, 50, 51]);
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
  assert.equal(shown(today, night), night);
});

test("a trade at a new high, and then an answer from just before it: the bar reaches up to the trade", () => {
  // The trade's price with the older answer's day so far, as `newestOf` hands them on.
  const now = { A: quote(108, TRADING + 60_000) }, first = makeToday(), again = makeToday();
  first.hear({ today: null, quotes: now });
  assert.deepEqual(shown(first, evening).bars.at(-1), { time: "2026-12-22", open: NaN, high: 108, low: 99, close: 108, volume: 500, partial: true, closeBefore: 100 });
  again.hear({ today: seen(TRADING), quotes: now });
  assert.deepEqual([again.of("A")!.bar.high, again.of("A")!.bar.close], [108, 108]);
  again.hear({ today: null, quotes: { A: quote(97, TRADING + 90_000) } });
  assert.deepEqual([again.of("A")!.bar.low, again.of("A")!.bar.close], [97, 97]);
});

test("the stock's own answer of the same second doesn't take its bar back from a trade of the row", () => {
  const today = makeToday(), opening = Date.parse("2026-12-22T14:30:00Z");
  today.hear({ today: seen(opening), quotes: { A: quote(105, opening, { traded: true, soFar: { high: 104, low: 99, volume: 500 } }) } });
  const { close, high, open } = today.of("A")!.bar;
  assert.deepEqual({ close, high, open }, { close: 105, high: 105, open: 101 });
  today.hear({ today: null, quotes: { A: quote(105, opening) } });
  assert.equal(today.of("A")!.bar.close, 103, "an answer about the rows is no later than its own");
});

test("once the day is over a row's trade of the same second doesn't change its bar", () => {
  const today = makeToday(), day = seen(TRADING);
  today.hear({ today: { ...day, bar: { ...day.bar, partial: undefined } }, quotes: { A: quote(105, TRADING, { traded: true, soFar: { high: 104, low: 99, volume: 500 } }) } });
  assert.equal(today.of("A")!.bar.close, 103);
});

test("of a finished day's two volumes the larger stays, whether the night's or the stock's own bar has it", () => {
  const night = (volume: number, more: Partial<Bar> = {}) => prices(bar("2026-12-21", 100), { ...bar("2026-12-22", 103), volume, ...more });
  const volumeWith = (history: History, volume: number, more: Partial<Bar> = {}) => withToday(history, { previousClose: 100, bar: { ...bar("2026-12-22", 103), volume, ...more } })!.bars.at(-1)!.volume;
  assert.deepEqual([volumeWith(night(6800), 6900), volumeWith(night(6900), 6800), volumeWith(night(-1), 6900), volumeWith(night(6900), -1)], [6900, 6900, 6900, 6900]);
  assert.equal(volumeWith(night(6900, { partial: true }), 6800), 6800, "what was there while it traded gives way");
});
