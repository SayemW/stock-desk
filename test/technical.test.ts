import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar } from "../src/shared/types.ts";
import { changes, strengthLines } from "../src/web/technical.ts";

const bars = (from: string, count: number, close: (i: number) => number): Bar[] => Array.from({ length: count }, (_, i) => {
  const time = new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10), price = close(i);
  return { time, open: price, high: price, low: price, close: price, volume: 1 };
});

test("this year's change is from the last close of the year before", () => {
  // The last day of 2025 closes at 100, and every day of 2026 a point higher.
  const lines = changes(bars("2025-12-31", 11, (i) => 100 + i));
  assert.deepEqual(lines, [["Day", "+0.9%", "up"], ["Week", "+4.8%", "up"], ["Month", "—", ""], ["Quarter", "—", ""], ["This year", "+10.0%", "up"]]);
  // Listed this year: there's nothing to compare with.
  assert.equal(changes(bars("2026-03-02", 5, () => 10)).at(-1)![1], "—");
});

test("earlier RS Ratings stand beside when they are from, a dash where there was none", () => {
  const before = [80, 70, null, 55].map((rank, i) => ({ date: `2026-0${i + 1}-01`, rank }));
  assert.deepEqual(strengthLines(85, before).map(([name, value]) => `${name} ${value}`),
    ["Now 85", "A week ago 80", "Four weeks ago 70", "Six months ago —", "A year ago 55"]);
  assert.ok(strengthLines(undefined, []).every(([, value]) => value === "—"));
});
