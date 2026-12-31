import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionBefore } from "../src/shared/calendar.ts";
import { daysBefore } from "../src/shared/full-day.ts";
import { atPrice } from "../src/shared/live.ts";
import { fullDay, pack, priceValues } from "../src/shared/measures.ts";
import { NOT_KNOWN } from "../src/shared/volume.ts";
import type { Bar } from "../src/shared/types.ts";

const TODAY = "2026-12-22";
const days = [TODAY];
while (days.length < 80) days.unshift(sessionBefore(days[0]!));
const bars: Bar[] = days.map((time, i) => {
  const close = 100 + 8 * Math.sin(i), low = close - 1 - (i % 3), high = close + 2 + (i % 2);
  return { time, open: close, high, low, close, volume: 1000 + 37 * ((i * 7) % 11) };
});
const last = bars.at(-1)!, change = 100 * (last.close / bars.at(-2)!.close - 1);
const quote = { price: last.close, change, day: TODAY, whole: last };
const FIGURES = ["volume", "volumeVsAverage", "avgVolume", "dollarVolume", "upDownVolume", "closingRange", "range"];

/** What the server has stored with these bars. */
function stored(of: Bar[]) {
  const s = pack(of);
  return { values: priceValues(s, new Map()), priceDay: of.at(-1)!.time, before: daysBefore(s, fullDay(s)) };
}
function same(now: Record<string, unknown>, then: Record<string, unknown>) {
  for (const id of FIGURES) assert.ok(typeof then[id] === "number" && Math.abs(Number(now[id]) - then[id]) < 1e-6 * Math.abs(then[id]) + 1e-9, `${id}: ${String(now[id])}, not ${String(then[id])}`);
}

test("once today is over, the table has what tonight's download will say", () => {
  same(atPrice(stored(bars.slice(0, -1)), quote), stored(bars).values);
  // Downloaded while today was trading.
  same(atPrice(stored([...bars.slice(0, -1), { ...last, volume: 5, partial: true }]), quote), stored(bars).values);
});

test("while today trades, or with a day missing, the last full day's stay", () => {
  for (const now of [atPrice(stored(bars.slice(0, -1)), { ...quote, whole: undefined }), atPrice(stored(bars.slice(0, -2)), quote)]) {
    for (const id of FIGURES) assert.ok(!(id in now), id);
  }
});

test("on a split's first day the days before count in today's shares", () => {
  const old = bars.slice(0, -1).map((b) => ({ ...b, open: b.open * 10, high: b.high * 10, low: b.low * 10, close: b.close * 10, volume: b.volume / 10 }));
  same(atPrice(stored(old), quote), stored(bars).values);
});

test("a new listing has its volume and closing range, and dashes for the averages", () => {
  const now = atPrice(stored(bars.slice(-6, -1)), quote);
  assert.equal(now.volume, last.volume);
  assert.deepEqual([now.volumeVsAverage, now.range], [null, null]);
});

test("a volume that isn't known yet is a dash, also on a day at one price, and the averages go by the other days", () => {
  for (const day of [last, { ...last, high: last.close, low: last.close }]) {
    const now = atPrice(stored(bars.slice(0, -1)), { ...quote, whole: { ...day, volume: NOT_KNOWN } }), others = bars.slice(-50, -1);
    assert.deepEqual([now.volume, now.volumeVsAverage], [null, null]);
    assert.ok(Math.abs(Number(now.avgVolume) - others.reduce((sum, b) => sum + b.volume, 0) / others.length) < 1e-6);
  }
});
