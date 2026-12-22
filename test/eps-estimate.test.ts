import assert from "node:assert/strict";
import { test } from "node:test";
import { withEstimates } from "../src/shared/eps-estimate.ts";
import type { Period } from "../src/shared/types.ts";

const quarter = (end: string, sales: number | null, margin: number | null, eps: number | null = null, epsChange: number | null = null) =>
  ({ start: "", end, eps, sales, margin, epsChange, salesChange: null, epsDerived: false, salesDerived: false, announced: null }) as Period;

test("a quarter without earnings per share gets its profit over the count in its own report", () => {
  const quarters = withEstimates([quarter("2025-09-30", 1000, 10), quarter("2026-06-30", 1000, null), quarter("2026-09-30", 2000, 15)],
    [{ from: "2025-08-01", shares: 80 }, { from: "2025-11-01", shares: 100 }, { from: "2026-11-01", shares: 120 }]);
  assert.deepEqual(quarters.map((q) => [q.eps, q.epsChange, q.epsEstimated]), [[1, null, true], [null, null, true], [2.5, 150, true]]);
});

test("one count serves for all quarters, and there's no change from a loss", () => {
  const quarters = withEstimates([quarter("2025-09-30", 1000, -10), quarter("2026-09-30", 2000, 15)], [{ from: "", shares: 100 }]);
  assert.deepEqual(quarters.map((q) => [q.eps, q.epsChange]), [[-1, null], [3, null]]);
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
