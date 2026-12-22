import assert from "node:assert/strict";
import { test } from "node:test";
import type { Period } from "../src/shared/types.ts";
import { columns } from "../src/web/figures-strip.ts";

test("each period lies between the last bar of the one before and its own", () => {
  const periods = ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"].map((end) => ({ end }) as Period);
  const times = ["2026-03-30", "2026-04-01", "2026-06-30", "2026-07-01"];
  // The first ended before the bars begin.
  assert.deepEqual(
    columns(periods, times).map((c) => [c.period.end, c.from, c.to]),
    [["2026-03-31", null, "2026-03-30"], ["2026-06-30", "2026-03-30", "2026-06-30"], ["2026-09-30", "2026-06-30", "2026-07-01"]],
  );
});
