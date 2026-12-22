import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar } from "../src/shared/types.ts";
import { leftOut } from "../src/web/chart.ts";

const day = (i: number) => new Date(Date.UTC(2000, 0, 1 + i)).toISOString().slice(0, 10);
const bars = Array.from({ length: 3000 }, (_, i): Bar => ({ time: day(i), open: 1, high: 1, low: 1, close: 1, volume: 1 }));

test("a long history leaves its oldest bars out at first, but none a drawn line needs", () => {
  assert.equal(leftOut(bars, null), 480);
  assert.equal(leftOut(bars.slice(0, 2520), null), 0);
  assert.equal(leftOut([], null), 0);
  assert.equal(leftOut(bars, day(100)), 100);
  assert.equal(leftOut(bars, day(2000)), 480);
  assert.equal(leftOut(bars, "1999-01-01"), 0);
  assert.equal(leftOut(bars, "2099-01-01"), 480);
});
