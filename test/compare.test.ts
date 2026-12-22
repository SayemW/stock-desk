import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar } from "../src/shared/types.ts";
import { align } from "../src/web/compare.ts";

const bars = (...days: [string, number][]) => days.map(([time, close]) => ({ time, close }) as Bar);

test("the other stock's closes are put on this one's days, with gaps where it didn't trade", () => {
  const mine = bars(["2026-01-05", 1], ["2026-01-09", 1], ["2026-01-16", 1], ["2026-01-23", 1]);
  // Nothing in the week to the 16th; a short week still counts for the 23rd.
  const theirs = bars(["2026-01-02", 9], ["2026-01-05", 10], ["2026-01-08", 11], ["2026-01-22", 12]);
  assert.deepEqual(align(mine, theirs), [10, 11, null, 12]);
});
