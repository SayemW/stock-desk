import assert from "node:assert/strict";
import { test } from "node:test";
import type { IntradayBar } from "../src/shared/intraday.ts";
import { anotherDay, closesBefore, wallClock } from "../src/web/intraday-chart.ts";

const at = (time: string) => Date.parse(time) / 1000;
const bar = (time: string, close: number): IntradayBar => ({ at: at(time), open: close, high: close, low: close, close, volume: 1 });
const shown = (bars: IntradayBar[]) => wallClock(bars).map((t) => new Date(t * 1000).toISOString().slice(0, 16));

test("bars are placed by the clock in New York, in winter and in summer", () => {
  const bars = [bar("2026-07-01T13:30:00Z", 1), bar("2026-07-01T19:55:00Z", 1), bar("2026-12-22T14:30:00Z", 1), bar("2026-12-22T20:59:00Z", 1)];
  assert.deepEqual(shown(bars), ["2026-07-01T09:30", "2026-07-01T15:55", "2026-12-22T09:30", "2026-12-22T15:59"]);
});

test("the week the clocks change, each day has its own difference", () => {
  assert.deepEqual(shown([bar("2026-10-30T13:30:00Z", 1), bar("2026-11-02T14:30:00Z", 1)]), ["2026-10-30T09:30", "2026-11-02T09:30"]);
});

test("each day is measured from the last close of the day before it", () => {
  const bars = [bar("2026-12-21T14:30:00Z", 10), bar("2026-12-21T20:55:00Z", 12), bar("2026-12-22T14:30:00Z", 13), bar("2026-12-22T14:35:00Z", 14)];
  const prices = { symbol: "A", every: 5 as const, previousClose: null, bars, fetchedAt: "" };
  assert.deepEqual(closesBefore(wallClock(bars), { prices: { ...prices, previousClose: 9 }, daily: [] }), [9, 9, 12, 12]);
  assert.deepEqual(closesBefore(wallClock(bars), { prices, daily: [] }), [null, null, 12, 12]);
  // The official closes come first, where they are known.
  const daily = ["2026-12-21", "2026-12-22"].map((time) => ({ time, open: 1, high: 1, low: 1, close: 12.5, volume: 1 }));
  assert.deepEqual(closesBefore(wallClock(bars), { prices, daily }), [null, null, 12.5, 12.5]);
  // Before a 1-for-10 split, on the old shares still.
  const old = daily.map((bar) => ({ ...bar, close: 1.25 }));
  assert.deepEqual(closesBefore(wallClock(bars), { prices, daily: old }), [null, null, 12, 12]);
});

test("bars of another day are told from more of the same one", () => {
  const held = [bar("2026-12-21T20:55:00Z", 10)];
  assert.equal(anotherDay(held, [bar("2026-12-21T20:55:00Z", 11)]), false);
  assert.equal(anotherDay(held, [bar("2026-12-21T20:55:00Z", 11), bar("2026-12-22T14:30:00Z", 1)]), true);
  assert.equal(anotherDay(held, []), false, "nothing new");
  assert.equal(anotherDay([], held), true, "nothing was held");
});
