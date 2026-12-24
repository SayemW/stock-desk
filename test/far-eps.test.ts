import assert from "node:assert/strict";
import { test } from "node:test";
import { WHY_FAR, withoutFar } from "../src/shared/far-eps.ts";
import type { Financials, Period } from "../src/shared/types.ts";
import { reported } from "../src/web/earnings-card.ts";
import { epsTitle } from "../src/web/eps-mark.ts";
import { stripOf } from "../src/web/figures-strip.ts";

const period = (end: string, eps: number | null, more: Partial<Period> = {}) => ({ start: "", end, eps, sales: 5e6, epsChange: 50, salesChange: 10, announced: "2026-08-12", ...more }) as Period;
const figures = (...quarters: Period[]): Financials => ({ quarters, years: quarters, note: null });
const TOGETHER = [{ date: "2026-05-01", ratio: 0.01 }];

test("above 1,000 a share before a reverse split a dash is shown, with its change and why", () => {
  const { quarters, years } = withoutFar(figures(period("2025-06-30", -2_363_222), period("2026-03-31", -1000), period("2026-06-30", -3)), TOGETHER);
  assert.deepEqual(quarters.map((q) => [q.eps, q.epsChange]), [[null, 50], [-1000, 50], [-3, 50]]);
  assert.deepEqual(years, quarters);
  assert.equal(epsTitle(quarters[0]!), WHY_FAR);
  assert.ok(reported(quarters[0]!, quarters).lines.some((line) => line.text === WHY_FAR));
  const cells = stripOf(quarters, quarters.map((q) => q.end), "Quarter").boxes.map((box) => box.cells[0]!);
  assert.deepEqual([cells[0]!.now, cells[2]!.now, cells[2]!.then], ["—", "-3.00", ""], "nor beside the year after");
});

test("a company that really earns so much a share keeps its figures", () => {
  const won = figures(period("2025-12-31", 15_261), period("2026-06-30", -7_512));
  assert.deepEqual(withoutFar(won, []), won);
  assert.deepEqual(withoutFar(won, [{ date: "2025-01-02", ratio: 0.1 }, { date: "2026-09-01", ratio: 2 }]), won, "put together before, or split since");
});

test("an adjusted or estimated figure goes with its mark, and a message passes", () => {
  const [quarter] = withoutFar(figures(period("2025-06-30", 4200, { epsEstimated: true, adjusted: { before: 1, eps: 4100, epsChange: 1 } })), TOGETHER).quarters;
  assert.deepEqual([quarter!.eps, quarter!.adjusted, quarter!.epsEstimated], [null, undefined, undefined]);
  assert.equal(withoutFar("Not found", TOGETHER), "Not found");
});
