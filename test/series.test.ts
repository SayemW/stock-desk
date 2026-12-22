import assert from "node:assert/strict";
import { test } from "node:test";
import { packer } from "../src/server/series.ts";
import { pack } from "../src/shared/measures.ts";
import type { Bar } from "../src/shared/types.ts";

const bars = (days: string[], from = 1): Bar[] => days.map((time, i) => ({ time, open: from + i, high: from + i + 1, low: from + i - 1, close: from + i, volume: 100 + i }));
const DAYS = ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"];

test("stocks with the same days share one list, others have their own", () => {
  const packed = packer(), [a, b, missed, other] = [
    packed("A", bars(DAYS)), packed("B", bars(DAYS, 5)),
    // As long, and from the same day to the same day.
    packed("C", bars([DAYS[0]!, DAYS[1]!, "2026-01-07x", DAYS[3]!])), packed("D", bars(DAYS.slice(1))),
  ];
  assert.equal(a.time, b.time);
  assert.deepEqual(missed.time, [DAYS[0], DAYS[1], "2026-01-07x", DAYS[3]]);
  assert.deepEqual(other.time, DAYS.slice(1));
  assert.deepEqual(b, pack(bars(DAYS, 5)));
});

test("a past day looks at the latest prices, unless they've changed since", () => {
  const latest = pack(bars(DAYS)), then = packer((symbol) => (symbol === "A" ? latest : undefined));
  const same = then("A", bars(DAYS.slice(0, 2)));
  assert.equal(same.close.buffer, latest.close.buffer);
  assert.deepEqual(same, pack(bars(DAYS.slice(0, 2))));
  // After a split, or for a stock that isn't among the latest.
  const split = then("A", bars(DAYS.slice(0, 2), 10));
  assert.notEqual(split.close.buffer, latest.close.buffer);
  assert.deepEqual(split, pack(bars(DAYS.slice(0, 2), 10)));
  assert.deepEqual(then("B", bars(DAYS)), latest);
  // One bar more than the latest ones have.
  assert.deepEqual(then("A", bars([...DAYS, "2026-01-09"])), pack(bars([...DAYS, "2026-01-09"])));
});
