import assert from "node:assert/strict";
import { test } from "node:test";
import { withOlder } from "../src/shared/older.ts";
import type { Bar, History } from "../src/shared/types.ts";

const bar = (time: string, close: number, volume = 100): Bar => ({ time, open: close, high: close + 1, low: close - 1, close, volume });
const history = (bars: Bar[], more: Partial<History> = {}): History => ({ symbol: "A", bars, splits: [], firstTradeDate: null, fetchedAt: "", ...more });
const OLD = [bar("2024-01-02", 10), bar("2024-01-03", 11), bar("2024-01-04", 12), bar("2024-01-05", 13)];

test("older bars go before the recent ones, which win on the days both have", () => {
  const recent = history([bar("2024-01-04", 12.01), bar("2024-01-05", 13), bar("2024-01-08", 14)], { older: true });
  const all = withOlder(recent, history(OLD));
  assert.deepEqual(all.bars.map((b) => b.close), [10, 11, 12.01, 13, 14]);
  assert.equal(all.older, undefined);
});

test("after a split since, the older prices are brought to today's shares", () => {
  const recent = history([bar("2024-01-04", 6, 200), bar("2024-01-05", 6.5, 200)], { older: true, splits: [{ date: "2024-01-08", ratio: 2 }] });
  const all = withOlder(recent, history(OLD, { splits: [{ date: "2024-01-03", ratio: 3 }] }));
  assert.deepEqual(all.bars.map((b) => [b.close, b.high, b.volume]), [[5, 5.5, 200], [5.5, 6, 200], [6, 7, 200], [6.5, 7.5, 200]]);
  assert.deepEqual(all.splits.map((s) => s.date), ["2024-01-03", "2024-01-08"]);
});

test("older prices that don't go with the recent ones are left out", () => {
  const recent = history([bar("2024-01-04", 6), bar("2024-01-05", 13)], { older: true });
  assert.deepEqual(withOlder(recent, history(OLD)).bars, recent.bars);
  // Not a day in common: nothing says whether they're the same shares.
  const later = history([bar("2024-02-01", 12)], { older: true });
  assert.deepEqual(withOlder(later, history(OLD)).bars, later.bars);
  assert.deepEqual(withOlder(history([], { older: true }), history(OLD)).bars, []);
});

test("the S&P 500's older prices are in weeks, each dated by its last session", () => {
  const recent = history(["08", "09", "10", "11", "12", "16"].map((day, i) => bar(`2024-01-${day}`, 20 + i)), { older: true });
  // The week of the first recent day is in both; Friday the 12th closes at the same price in days and in weeks.
  const weeks = history([bar("2023-12-29", 9, 500), bar("2024-01-05", 13, 500), bar("2024-01-12", 24, 500), bar("2024-01-16", 25)]);
  const all = withOlder(recent, weeks);
  assert.deepEqual(all.bars.map((b) => b.time), ["2023-12-29", "2024-01-05", "2024-01-08", "2024-01-09", "2024-01-10", "2024-01-11", "2024-01-12", "2024-01-16"]);
  assert.deepEqual(all.bars.map((b) => b.close), [9, 13, 20, 21, 22, 23, 24, 25]);
});
