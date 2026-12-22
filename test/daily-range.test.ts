import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyRange } from "../src/shared/series.ts";

const bar = (i: number, high = 11, low = 9, close = 10) => ({ time: `2026-01-${String(i).padStart(2, "0")}`, open: close, high, low, close, volume: 1 });

test("the average true range counts gaps and leaves out a day still trading", () => {
  const flat = Array.from({ length: 22 }, (_, i) => bar(i + 1));
  assert.equal(dailyRange(flat), 20);
  assert.equal(dailyRange(flat.slice(1)), null);
  // A gap up from 10 to a day between 14 and 16 is a range of 6, not 2.
  const gapped = [...flat.slice(0, -1), bar(22, 16, 14, 15)];
  assert.ok(Math.abs(dailyRange(gapped)! - (100 * (20 * 2 + 6)) / 21 / 15) < 1e-9);
  assert.equal(dailyRange([...flat, { ...bar(23, 30, 1, 2), partial: true }]), 20);
});
