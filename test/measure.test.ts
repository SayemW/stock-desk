import assert from "node:assert/strict";
import { test } from "node:test";
import { measured } from "../src/web/measure-box.ts";

const days = ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"].map((time, i) => ({ time, volume: (i + 1) * 1_000_000 }));
const at = (time: string | number, price: number) => ({ time, price });

test("up: the change, the bars after the first one, the days between and the volume of those bars", () => {
  assert.deepEqual(measured({ from: at("2026-12-17", 100), to: at("2026-12-22", 112.5) }, days),
    { rises: true, lines: ["+12.50 (+12.5%)", "3 bars, 5 days", "Volume 9.0M"] });
});

test("back and down: with a minus, and again without the bar it begins on", () => {
  assert.deepEqual(measured({ from: at("2026-12-22", 100), to: at("2026-12-21", 90) }, days),
    { rises: false, lines: ["-10.00 (-10.0%)", "-1 bar, -1 day", "Volume 3.0M"] });
});

test("over a day whose volume isn't known there is none", () => {
  const lost = days.map((day, i) => (i === 2 ? { ...day, volume: 0, high: 2, low: 1 } : day));
  const line = (to: string) => measured({ from: at("2026-12-17", 100), to: at(to, 101) }, lost).lines[2];
  assert.deepEqual([line("2026-12-18"), line("2026-12-22")], ["Volume 2.0M", "Volume not known"]);
});

test("on one bar there is no volume between", () => {
  assert.deepEqual(measured({ from: at("2026-12-22", 100), to: at("2026-12-22", 101) }, days).lines, ["+1.00 (+1.0%)", "0 bars, 0 days"]);
});

test("a small move has as many places as the stock's price", () => {
  const change = (from: number, to: number) => measured({ from: at("2026-12-21", from), to: at("2026-12-22", to) }, days).lines[0];
  assert.deepEqual([change(6, 6.09), change(6.09, 6), change(0.15, 0.1625)], ["+0.09 (+1.5%)", "-0.09 (-1.5%)", "+0.0125 (+8.3%)"]);
});

test("within the day the time is in hours and minutes, and over days in both", () => {
  const start = Date.UTC(2026, 11, 21, 9, 30) / 1000, bars = [0, 85 * 60, 86_400, 86_400 + 2 * 3600].map((passed) => ({ time: start + passed, volume: 500 }));
  const time = (i: number, from = 0) => measured({ from: at(bars[from]!.time, 10), to: at(bars[i]!.time, 10) }, bars).lines[1];
  assert.deepEqual([time(1), time(2), time(3), time(0, 1)], ["1 bar, 1 h 25 min", "2 bars, 1 day", "3 bars, 1 day 2 h", "-1 bar, -1 h 25 min"]);
});
