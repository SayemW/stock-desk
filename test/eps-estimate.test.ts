import assert from "node:assert/strict";
import { test } from "node:test";
import { countsOf, estimated, withEstimates } from "../src/shared/eps-estimate.ts";
import type { Period } from "../src/shared/types.ts";

const quarter = (end: string, sales: number | null, margin: number | null, eps: number | null = null, epsChange: number | null = null) =>
  ({ start: "", end, eps, sales, margin, epsChange, salesChange: null, epsDerived: false, salesDerived: false, announced: null }) as Period;

test("a quarter without earnings per share gets its profit over the count in its own report", () => {
  const quarters = withEstimates([quarter("2025-09-30", 1000, 10), quarter("2026-06-30", 1000, null), quarter("2026-09-30", 2000, 15)],
    [{ from: "2025-08-01", shares: 80 }, { from: "2025-11-01", shares: 100 }, { from: "2026-11-01", shares: 120 }]);
  assert.deepEqual(quarters.map((q) => [q.eps, q.epsChange, q.epsEstimated]), [[1, null, true], [null, null, true], [2.5, 150, true]]);
});

test("one count serves for all quarters, and a change from a loss is marked", () => {
  const quarters = withEstimates([quarter("2025-09-30", 1000, -10), quarter("2026-09-30", 2000, 15)], [{ from: "", shares: 100 }]);
  assert.deepEqual(quarters.map((q) => [q.eps, q.epsChange, q.epsFromLoss]), [[-1, null, undefined], [3, 400, true]]);
});

test("filed figures aren't compared with estimates: recent ones all become estimates, old ones stay", () => {
  const list = [quarter("2020-09-30", 1000, 10, 0.7, 5), quarter("2025-09-30", 1000, 10, 0.9, 8), quarter("2026-09-30", 2000, 10)];
  assert.deepEqual(withEstimates(list, [{ from: "", shares: 100 }]).map((q) => [q.eps, q.epsChange, q.epsEstimated ?? false]),
    [[0.7, 5, false], [1, null, true], [2, 100, true]]);
});

test("companies that file earnings per share, or have no count or profit, stay as they are", () => {
  const files = [quarter("2025-09-30", 1000, 10), quarter("2026-09-30", 2000, 10, 1.9)];
  assert.equal(withEstimates(files, [{ from: "", shares: 100 }]), files);
  const none = [quarter("2026-09-30", 2000, 10)], noProfit = [quarter("2026-09-30", 2000, null)];
  assert.equal(withEstimates(none, []), none);
  assert.equal(withEstimates(noProfit, [{ from: "", shares: 100 }]), noProfit);
});

test("one quarter without earnings per share doesn't replace the filed ones; two do", () => {
  const list = [quarter("2026-03-31", 1000, 10, 0.9), quarter("2026-06-30", 1000, 10, 0.9), quarter("2026-09-30", 2000, 10)];
  assert.equal(withEstimates(list, [{ from: "", shares: 100 }]), list);
  const two = withEstimates([...list, quarter("2026-12-31", 2000, 10)], [{ from: "", shares: 100 }]);
  assert.deepEqual(two.map((q) => q.eps), [1, 1, 2, 2]);
});

test("fiscal years are estimated from their profits, the oldest by the first count, and only with the quarters", () => {
  const year = (y: number, eps: number | null = null) => quarter(`${y}-12-31`, 9000, null, eps);
  const annuals = [2022, 2023, 2024, 2025].map((y, i) => ({ end: `${y}-12-31`, netIncome: 1_000_000 * (i + 1), equity: null }));
  const known = { counts: [{ from: "2024-02-20", shares: 1_000_000 }, { from: "2026-02-20", shares: 500_000 }], shares: 500_000, annuals };
  const figures = { quarters: [quarter("2025-12-31", 1000, 10)], years: [year(2021, 0.7), year(2022), year(2023), year(2024), year(2025)] };
  assert.deepEqual(estimated(figures, known).years.map((y) => [y.eps, y.epsChange, y.epsEstimated ?? false]),
    [[0.7, null, false], [1, null, true], [2, 100, true], [6, 200, true], [8, (8 / 6 - 1) * 100, true]]);
  const files = { ...figures, quarters: [quarter("2025-12-31", 1000, 10, 1.9)] };
  assert.equal(estimated(files, known), files);
  const filed = { ...figures, years: [year(2024, 5), year(2025, 7)] };
  assert.equal(estimated(filed, known).years, filed.years);
});

test("counts of next to nothing aren't used", () => {
  assert.deepEqual(countsOf({ counts: [{ from: "2025-02-20", shares: 1 }, { from: "2026-02-20", shares: 50_000_000 }], shares: 50_000_000 }).map((c) => c.from), ["2026-02-20"]);
  assert.deepEqual(countsOf({ shares: 0 }), []);
  // A cover may count units of which each listed receipt is a thirtieth.
  const figures = { quarters: [quarter("2026-09-30", 20_000_000, -15)], years: [] };
  assert.equal(estimated(figures, { counts: [{ from: "2026-11-05", shares: 114_319 }], shares: 114_319, annuals: [] }), figures);
});

test("an estimate goes by the profit for common shares where that differs", () => {
  const quarters = withEstimates([{ ...quarter("2026-09-30", 2000, 15), common: 200 }], [{ from: "", shares: 100 }]);
  assert.equal(quarters[0]!.eps, 2);
});
