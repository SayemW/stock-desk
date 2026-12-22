import assert from "node:assert/strict";
import { test } from "node:test";
import type { Period } from "../src/shared/types.ts";
import { columns, rowMiddles, stripOf } from "../src/web/figures-strip.ts";

test("each period lies between the last bar of the one before and its own", () => {
  const periods = ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"].map((end) => ({ end }) as Period);
  const times = ["2026-03-30", "2026-04-01", "2026-06-30", "2026-07-01"];
  // The first ended before the bars begin.
  assert.deepEqual(
    columns(periods, times).map((c) => [c.period.end, c.from, c.to]),
    [["2026-03-31", null, "2026-03-30"], ["2026-06-30", "2026-03-30", "2026-06-30"], ["2026-09-30", "2026-06-30", "2026-07-01"]],
  );
});

test("a cell has the year before beside it, and the change", () => {
  const period = (end: string, eps: number, epsChange: number | null) => ({ end, eps, epsChange, sales: null, salesChange: null, margin: 10 }) as Period;
  const strip = stripOf([period("2025-03-31", 1, null), period("2026-03-31", 1.5, 50)], ["2025-03-31", "2026-03-31"], "Qtr");
  assert.deepEqual(strip.names, ["Qtr EPS", "Qtr sales", "Margin"]);
  assert.deepEqual(strip.columns[1]!.cells.map((c) => [c.now, c.both, c.percent]), [
    ["1.50", "1.50 vs 1.00", "+50.0%"], ["—", "—", ""], ["10.0%", "10.0% vs 10.0%", ""],
  ]);
});

test("rows never run over each other: a low strip has fewer", () => {
  for (const height of [10, 20, 30, 42, 56, 90]) {
    const middles = rowMiddles(height);
    assert.equal(middles.length, Math.min(3, Math.max(1, Math.floor(height / 14))));
    for (let i = 1; i < middles.length; i++) assert.ok(middles[i]! - middles[i - 1]! >= 14);
  }
});
