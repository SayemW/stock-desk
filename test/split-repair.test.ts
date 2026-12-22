import assert from "node:assert/strict";
import { test } from "node:test";
import { repairSplits } from "../src/shared/split-repair.ts";
import type { Bar, Split } from "../src/shared/types.ts";

/** Weekdays from Monday 1 December 2025, with a close and a volume for each. */
function days(...parts: [count: number, close: number, volume: number][]): Bar[] {
  let t = Date.UTC(2025, 11, 1);
  return parts.flatMap(([count, close, volume]) => Array.from({ length: count }, () => {
    while ([0, 6].includes(new Date(t).getUTCDay())) t += 86_400_000;
    const time = new Date(t).toISOString().slice(0, 10);
    t += 86_400_000;
    return { time, open: close, high: close, low: close, close, volume };
  }));
}
const closes = (bars: Bar[]) => [...new Set(bars.map((b) => b.close))];
const split = (date: string, ratio: number): Split => ({ date, ratio });

test("a reverse split missing from the days before it, or before the year, is put on them", () => {
  // 1:20 on Thursday 15 January; the prices change over a day later.
  const late = repairSplits(days([34, 2, 20_000], [20, 38, 1000]), [split("2026-01-15", 0.05)]);
  assert.deepEqual(closes(late.bars), [40, 38]);
  assert.deepEqual([...new Set(late.bars.map((b) => b.volume))], [1000]);
  // The split is in March, but only the days from January on have it.
  const year = repairSplits(days([23, 2, 20_000], [60, 41, 1000]), [split("2026-03-09", 0.05)]);
  assert.deepEqual(closes(year.bars), [40, 41]);
  assert.equal(year.notes.length, 1);
});

test("a forward split is found the same way", () => {
  assert.deepEqual(closes(repairSplits(days([30, 80, 1000], [20, 19, 4000]), [split("2026-01-12", 4)]).bars), [20, 19]);
});

test("a split listed twice is taken off the older days once, and off the list", () => {
  const twice = [split("2026-01-12", 0.1), split("2026-01-14", 0.1)];
  const { bars, splits } = repairSplits(days([30, 500, 100], [20, 48, 1000]), twice);
  assert.deepEqual(closes(bars), [50, 48]);
  assert.equal(splits.length, 1);
});

test("a day without trades that only repeats the price before it times the ratio is dropped", () => {
  const { bars } = repairSplits(days([30, 100, 1000], [1, 4, 0], [20, 90, 1000]), [split("2026-01-12", 0.04)]);
  assert.deepEqual(closes(bars), [100, 90]);
  assert.equal(bars.length, 50);
});

test("as at an unlisted split, the days before are left out", () => {
  const { bars, notes } = repairSplits(days([30, 0.45, 80_000], [20, 15, 9000]), []);
  assert.deepEqual([closes(bars), bars.length, notes.length], [[15], 20, 1]);
});

test("a jump into a day that is still trading isn't judged until the day is over", () => {
  const bars = days([30, 0.106, 6_000_000], [1, 2.98, 150_000]);
  const open = bars.with(-1, { ...bars.at(-1)!, partial: true });
  assert.deepEqual(repairSplits(open, []), { bars: open, splits: [], notes: [] });
  assert.equal(repairSplits(bars, []).bars.length, 1);
});

test("what a stock really does stays as it is", () => {
  const real: [string, Bar[], Split[]][] = [
    ["a crash", days([30, 100, 1000], [20, 9, 90_000]), []],
    ["a crash on the day of a split", days([30, 116, 1000], [20, 9.2, 5000]), [split("2026-01-12", 0.0333)]],
    ["a rise with volume", days([30, 1, 1000], [20, 12, 500_000]), []],
    ["a rise with volume near a split", days([30, 1, 1000], [20, 9, 500_000]), [split("2026-01-12", 0.1)]],
    ["a fall by nearly half as the year starts, before a 2:1 split", days([23, 100, 1000], [60, 53, 5000]), [split("2026-03-09", 2)]],
    ["a stock dividend", days([30, 100, 1000], [20, 95.2, 1000]), [split("2026-01-12", 1.05)]],
    ["a split already in the prices", days([30, 50, 1000], [20, 51, 1000]), [split("2026-01-12", 0.1)]],
    ["a split before the first day", days([3, 5, 1000], [20, 50, 1000]), [split("2025-11-03", 0.1)]],
  ];
  for (const [what, bars, splits] of real) {
    const after = repairSplits(bars, splits);
    assert.deepEqual([after.bars, after.splits, after.notes], [bars, splits, []], what);
  }
});
