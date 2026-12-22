import assert from "node:assert/strict";
import { test } from "node:test";
import type { SeriesMarker, Time } from "lightweight-charts";
import type { Bar } from "../src/shared/types.ts";
import { barFrom, priceMarks, splitMarkers } from "../src/web/chart-marks.ts";

const bar = (time: string, high = 11, low = 9): Bar => ({ time, open: 10, high, low, close: 10, volume: 1 });
const bars = ["2026-01-02", "2026-01-05", "2026-01-06", "2026-01-09"].map((day) => bar(day));

test("a day goes on its own bar, or the next one there is", () => {
  assert.equal(barFrom(bars, "2025-01-01")?.time, "2026-01-02");
  assert.equal(barFrom(bars, "2026-01-05")?.time, "2026-01-05");
  assert.equal(barFrom(bars, "2026-01-07")?.time, "2026-01-09");
  assert.equal(barFrom(bars, "2026-01-10"), undefined);
  assert.equal(barFrom([], "2026-01-10"), undefined);
});

test("splits are written as they are quoted, and one after the last bar is left out", () => {
  const splits = [{ date: "2026-01-03", ratio: 4 }, { date: "2026-01-06", ratio: 0.1 }, { date: "2026-02-01", ratio: 2 }];
  assert.deepEqual(splitMarkers(splits, bars, "red").map((m) => [m.time, m.text]), [["2026-01-05", "4:1"], ["2026-01-06", "1:10"]]);
});

test("prices are written at the turns, clear of a marker on the same side, with the first trade last", () => {
  const month = Array.from({ length: 25 }, (_, i) => bar(`2026-03-${String(i + 1).padStart(2, "0")}`, 20 - Math.abs(i - 12), 9 - (i === 12 ? 1 : 0)));
  const split: SeriesMarker<Time> = { time: "2026-03-13", position: "aboveBar", shape: "square", color: "red" };
  const marks = priceMarks(month, "D", "2026-03-01", [split]);
  const peak = marks.find((m) => m.above && m.time === "2026-03-13");
  assert.deepEqual([peak?.price, peak?.clear], [20, true]);
  const low = marks.find((m) => !m.above && m.time === "2026-03-13");
  assert.deepEqual([low?.price, low?.clear], [8, false]);
  assert.equal(marks.at(-1)?.text, "first trade 2026-03-01");
});
