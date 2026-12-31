import assert from "node:assert/strict";
import { test } from "node:test";
import { othersThanGiven, withGivenQuarters, type Given } from "../src/shared/fourth-quarters.ts";
import type { Period } from "../src/shared/types.ts";

const quarter = (end: string, eps: number, epsDerived = false): Period =>
  ({ start: "", end, eps, epsChange: null, epsDerived, sales: null, salesChange: null, salesDerived: false, announced: null });
const given = (quarter: string, now: number | null, before: number | null): Given => ({ quarter, official: { now, before } });

test("a fourth quarter is the release's figure, and the changes that rest on it follow", () => {
  // Meta: the year less its other quarters gives 7.98, the company said 8.02.
  const quarters = [quarter("2023-12-31", 5.33, true), quarter("2024-12-31", 7.98, true), quarter("2025-12-31", 8.87, true)];
  const put = withGivenQuarters(quarters, [given("2024-12-31", 8.02, 5.33), given("2025-12-31", 8.88, 8.02)]);
  assert.deepEqual(put.map((q) => [q.eps, q.epsChange && Math.round(q.epsChange * 10) / 10]), [[5.33, null], [8.02, 50.5], [8.88, 10.7]]);
});

test("without its own release a quarter takes what the one a year later says, and the end of a month will do", () => {
  const [q] = withGivenQuarters([quarter("2024-09-28", 0.26, true)], [given("2025-09-30", null, 0.25)]);
  assert.equal(q!.eps, 0.25);
});

test("filed and estimated quarters stay, and so does one far from what the release says", () => {
  const filed = quarter("2024-03-31", 1), estimated = { ...quarter("2024-06-30", 1, true), epsEstimated: true as const }, far = quarter("2024-12-31", 1, true);
  const releases = [given("2024-03-31", 1.02, null), given("2024-06-30", 1.02, null), given("2024-12-31", 1.4, null)];
  assert.deepEqual(withGivenQuarters([filed, estimated, far], releases), [filed, estimated, far]);
  assert.deepEqual(othersThanGiven([filed, estimated, far], releases), [{ end: "2024-12-31", workedOut: 1, given: 1.4, isTaken: false }]);
});

test("a rise from a loss stays marked, and a loss that turns out as a profit loses the mark", () => {
  const quarters = [quarter("2023-12-31", -0.01, true), { ...quarter("2024-12-31", 0.5), epsFromLoss: true as const }];
  assert.equal(withGivenQuarters(quarters, [given("2023-12-31", -0.02, null)])[1]!.epsFromLoss, true);
  assert.equal(withGivenQuarters(quarters, [given("2023-12-31", 0.01, null)])[1]!.epsFromLoss, undefined);
});

test("a figure far off is taken where the quarter's profit agrees with it, and only there", () => {
  // Listed during the year, with ten times the shares since: the year less its other quarters is a profit, the quarter was a loss.
  const third = { ...quarter("2025-10-31", -0.4), sales: 200, margin: -20 };
  const fourth = { ...quarter("2026-01-31", 2.87, true), sales: 200, margin: -14.5 };
  const eps = (now: number, quarters = [third, fourth]) => withGivenQuarters(quarters, [given("2026-01-31", now, null)])[1]!.eps;
  assert.equal(eps(-0.29), -0.29);
  assert.equal(eps(0.29), 2.87);
  // The profit for common shares counts, where it's another.
  assert.equal(eps(-0.29, [third, { ...fourth, common: 280 }]), 2.87);
  // Without a filed figure beside it, the number of shares isn't known.
  assert.equal(eps(-0.29, [{ ...third, epsDerived: true }, fourth]), 2.87);
});

test("what the release of a year later says of a quarter goes before its own, unless it's far off", () => {
  // VOYA: 0.25 at first, 0.94 as put right a year later.
  const eps = (workedOut: number, own: number, later: number) => withGivenQuarters([quarter("2024-12-31", workedOut, true)], [given("2025-12-31", 1, later), given("2024-12-31", own, null)])[0]!.eps;
  assert.equal(eps(0.946, 0.25, 0.94), 0.94);
  assert.equal(eps(1.008, 1.01, 0.45), 1.01);
});
