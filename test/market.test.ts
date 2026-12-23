import assert from "node:assert/strict";
import { test } from "node:test";
import { breadthBuilder, sellingDays, unknownDay } from "../src/shared/market.ts";
import type { Bar } from "../src/shared/types.ts";

const day = (i: number) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
const bars = (rows: [close: number, volume: number][]): Bar[] =>
  rows.map(([close, volume], i) => ({ time: day(i), open: close, high: close, low: close, close, volume }));

test("heavy selling is a fall on more volume", () => {
  const data = bars([[100, 10], [99, 20], [98, 15], [98.9, 30], [98.8, 40], [97, 50]]);
  // Day 2 fell on less volume, and day 4 fell by only 0.1%.
  assert.deepEqual(sellingDays(data), [day(1), day(5)]);
});

test("a selling day is forgotten after 25 sessions, or a 5% rise", () => {
  const old: [number, number][] = [[100, 10], [99, 20]];
  for (let i = 0; i < 24; i++) old.push([99, 10]);
  assert.deepEqual(sellingDays(bars(old)), [day(1)]);
  assert.deepEqual(sellingDays(bars([...old, [99, 10]])), []);
  assert.deepEqual(sellingDays(bars([[100, 10], [99, 20], [103.9, 10]])), [day(1)]);
  assert.deepEqual(sellingDays(bars([[100, 10], [99, 20], [104, 10], [101, 5]])), []);
});

test("a fall with far less volume than usual isn't known yet, on the newest day alone", () => {
  // The S&P 500 as Yahoo gave it from the evening of 22 December 2026 on, in billions.
  const before: [number, number][] = [[7302, 5.13], [7310, 4.99], [7301, 8.88], [7349, 5.26]];
  const last = (close: number, volume: number) => bars([...before, [close, volume]]);
  assert.equal(unknownDay(last(7318, 2.68)), day(4));
  assert.deepEqual([unknownDay(last(7345, 2.68)), unknownDay(last(7318, 4.4)), unknownDay(last(7318, 5.4))], [null, null, null], "hardly a fall, a quiet day, and one that counts");
  assert.equal(unknownDay(bars([...before, [7318, 2.68], [7330, 5.1]])), null);
  const short = last(7318, 2.4);
  short.at(-1)!.time = "2026-12-24";
  assert.equal(unknownDay(short), null, "a half day has little volume");
  assert.deepEqual([unknownDay([]), unknownDay(last(7318, 2.68).slice(-1))], [null, null]);
});

test("breadth counts stocks above their averages, up and down, and at new highs and lows", () => {
  const builder = breadthBuilder();
  const rising = bars(Array.from({ length: 300 }, (_, i) => [100 + i, 10]));
  const falling = bars(Array.from({ length: 300 }, (_, i) => [1000 - i, 10]));
  builder.add(rising);
  builder.add(falling);
  builder.add(rising);
  const days = builder.finish();
  assert.equal(days.length, 251); // the first 49 bars have no 50-day average
  const last = days.at(-1)!;
  assert.deepEqual([last.date, last.stocks, last.up, last.down, last.highs, last.lows], [day(299), 3, 2, 1, 2, 1]);
  assert.ok(Math.abs(last.above50! - 200 / 3) < 0.01 && Math.abs(last.above200! - 200 / 3) < 0.01);
});

test("a young stock isn't counted for what it's too young for, nor a day few stocks have", () => {
  const builder = breadthBuilder();
  builder.add(bars(Array.from({ length: 60 }, (_, i) => [100 + i, 10])));
  const last = builder.finish().at(-1)!;
  assert.deepEqual([last.above200, last.highs, last.above50], [null, null, 100]);
  // 200 bars make a 200-day average, but not yet a year to be at a new high of.
  const half = breadthBuilder();
  half.add(bars(Array.from({ length: 220 }, (_, i) => [100 + i, 10])));
  assert.deepEqual([half.finish().at(-1)!.above200, half.finish().at(-1)!.highs], [100, null]);
  const two = breadthBuilder();
  for (let i = 0; i < 3; i++) two.add(bars(Array.from({ length: 60 }, () => [10, 1])));
  two.add(bars(Array.from({ length: 61 }, () => [10, 1])));
  assert.equal(two.finish().at(-1)!.date, day(59));
});

test("new listings are among the stocks counted, though they have no average yet", () => {
  const builder = breadthBuilder();
  const old = bars(Array.from({ length: 50 }, (_, i) => [100 + i, 10]));
  builder.add(old);
  builder.add(old.slice(-2));
  const last = builder.finish().at(-1)!;
  assert.deepEqual([last.stocks, last.up, last.above50], [2, 2, 100]);
});
