import assert from "node:assert/strict";
import { test } from "node:test";
import { inSingleShares } from "../src/shared/share-units.ts";
import type { Company, Period } from "../src/shared/types.ts";

/** Four quarters with a profit of 100 million, shared among that many shares. */
const quarters = (shares: number, more: Partial<Period> = {}) =>
  Array.from({ length: 4 }, () => ({ eps: 1e8 / shares, sales: 1e9, margin: 10, ...more }) as Period);
const company = (counts: number[], of: Period[]) =>
  ({ symbol: "A", quarters: of, years: [], shares: counts.at(-1) ?? null, counts: counts.map((shares, i) => ({ from: `2026-0${i + 1}-01`, shares })) }) as unknown as Company;
const after = (counts: number[], of: Period[]) => {
  const found = inSingleShares(company(counts, of));
  return [found.shares, ...found.counts!.map((c) => c.shares)];
};

test("a count filed in thousands or millions, or multiplied by them, is put in single shares", () => {
  assert.deepEqual(after([23_000_000_000, 24_000_000, 24_500, 25], quarters(24e6)), [25_000_000, 23_000_000, 24_000_000, 24_500_000, 25_000_000]);
  assert.equal(after([285_800_000_000], quarters(240e6))[0], 285_800_000);
});

test("any other difference stays as it was filed", () => {
  // One class of several, a share issue, a reverse split and a count of nothing.
  for (const count of [74e6, 900e6, 194e6 / 40, 0]) assert.equal(after([count], quarters(194e6))[0], count);
});

test("without profits that tell the number of shares nothing is changed", () => {
  const count = [285_800_000_000];
  assert.deepEqual(after(count, quarters(240e6).slice(0, 2)), [count[0], count[0]]);
  assert.deepEqual(after(count, quarters(240e6, { epsEstimated: true })), [count[0], count[0]]);
  assert.deepEqual(after(count, quarters(240e6, { margin: null })), [count[0], count[0]]);
  // Old EPS from before many reverse splits: the shares then are no measure of today's.
  assert.deepEqual(after([5_000_000], quarters(5000)), [5_000_000, 5_000_000]);
  assert.equal(inSingleShares({ ...company([], quarters(1e8)), counts: undefined }).counts, undefined);
});
