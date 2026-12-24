import assert from "node:assert/strict";
import { test } from "node:test";
import { withTrades } from "../src/shared/intraday.ts";
import type { Today } from "../src/shared/live.ts";
import { makeTrades } from "../src/shared/trades.ts";

const OPENED = Date.parse("2026-12-23T14:30:00Z"), day = "2026-12-23";
const said = (seconds: number, close: number, more: Partial<Today> = {}): Today =>
  ({ symbol: "AAA", bar: { time: day, open: 100, high: 102, low: 99, close, volume: 5000, partial: true }, previousClose: 98, at: OPENED + seconds * 1000, ...more });
const trade = (seconds: number, price: number, symbol = "AAA") => ({ symbol, price, at: OPENED + seconds * 1000, day });

test("trades since the server's answer move the close and stretch the day, and its volume stays", () => {
  const trades = makeTrades(), today = said(60, 101);
  assert.equal(trades.onto(today), today, "none yet");
  for (const [at, price] of [[61, 103], [62, 98.5], [63, 101.5]] as const) assert.ok(trades.add(trade(at, price), today));
  assert.deepEqual(trades.onto(today), { ...today, at: OPENED + 63_000, bar: { ...today.bar, high: 103, low: 98.5, close: 101.5 } });
  // An answer from between: what it has already goes, and what's later stays on top.
  assert.deepEqual(trades.onto(said(62.5, 98.5)).bar, { ...today.bar, high: 102, low: 99, close: 101.5 });
  const later = said(70, 101.7);
  assert.equal(trades.onto(later), later);
});

test("a trade stands over the server's answer of the same second: at the open many have the same one, and each moves the price", () => {
  for (const seconds of [0, 60, 6.5 * 3600 - 2]) {
    const trades = makeTrades(), today = said(seconds, 100);
    for (const price of [100.5, 100.8, 100.3]) {
      assert.ok(trades.add(trade(seconds, price), today));
      assert.equal(trades.onto(today).bar.close, price);
    }
  }
});

test("at the close the server's answer stands over a trade of the same second", () => {
  // As KO on 23 December 2026: the last streamed trade and the official close both of the last second, at two prices.
  for (const seconds of [6.5 * 3600 - 1, 6.5 * 3600, 6.5 * 3600 + 60]) {
    const trades = makeTrades(), before = said(seconds - 5, 101), answer = said(seconds, 101.2);
    assert.ok(trades.add(trade(seconds, 101.3), before));
    assert.equal(trades.onto(before).bar.close, 101.3);
    assert.equal(trades.onto(answer), answer);
    assert.equal(trades.onto(answer), answer, "and it's gone for good");
  }
});

test("one far off counts only once the next says about the same, and never makes a high alone", () => {
  const trades = makeTrades(), today = said(60, 101);
  assert.equal(trades.add(trade(61, 150), today), false);
  assert.ok(trades.add(trade(62, 101.2), today));
  assert.equal(trades.onto(today).bar.high, 102);
  assert.equal(trades.add(trade(63, 110), today), false);
  assert.ok(trades.add(trade(64, 110.5), today));
  assert.deepEqual([trades.onto(today).bar.high, trades.onto(today).bar.close], [110.5, 110.5]);
  assert.equal(trades.add(trade(63.5, 110), today), false, "late, and the price has moved on");
});

test("another stock's trades and another day's stay apart", () => {
  const trades = makeTrades(), today = said(60, 101);
  assert.ok(trades.add(trade(61, 101.1), today));
  const other = said(60, 20, { symbol: "BBB" });
  assert.equal(trades.onto(other), other);
  assert.ok(trades.add(trade(62, 20.1, "BBB"), today), "nothing to compare it with yet");
  assert.equal(trades.onto(other).bar.close, 20.1);
  assert.equal(trades.onto(today), today);
  const yesterday = said(-80_000, 20, { symbol: "BBB", bar: { ...today.bar, time: "2026-12-22" } });
  assert.equal(trades.onto(yesterday), yesterday);
  assert.equal(trades.onto(other).bar.close, 20.1, "still held for when today's bar comes");
});

test("a long time without an answer keeps the day's high and low", () => {
  const trades = makeTrades(), today = said(0, 101);
  for (let i = 1; i <= 5000; i++) trades.add(trade(i, i === 10 ? 104 : i === 20 ? 97 : 101), today);
  const { high, low, close } = trades.onto(today).bar;
  assert.deepEqual([high, low, close], [104, 97, 101]);
});

test("within the day a trade moves its bar or begins the next, and leaves those before alone", () => {
  const start = OPENED / 1000, bars = [{ at: start, open: 100, high: 101, low: 99, close: 100, volume: 9 }, { at: start + 300, open: 100, high: 100, low: 100, close: 100, volume: 5 }];
  const moved = withTrades(bars, 5, [trade(100, 50), trade(310, 102), trade(320, 101), trade(601, 103), trade(605, 104)]);
  assert.deepEqual(moved, [bars[0], { ...bars[1], high: 102, close: 101 }, { at: start + 600, open: 103, high: 104, low: 103, close: 104, volume: 0 }]);
  assert.equal(bars[1]!.close, 100);
  assert.deepEqual(withTrades(bars, 5, [{ price: 9, at: OPENED + 86_400_000 }]), bars, "another day");
  assert.deepEqual(withTrades([], 5, [trade(1, 9)]), []);
});

test("once the day is over the server's answer stands, also for a stock whose last trade was long before the close", () => {
  const trades = makeTrades(), seconds = 6 * 3600, during = said(seconds, 100);
  assert.ok(trades.add(trade(seconds, 100.5), during));
  assert.equal(trades.onto(during).bar.close, 100.5);
  const over = { ...during, bar: { ...during.bar, partial: undefined } };
  assert.equal(trades.onto(over), over);
});
