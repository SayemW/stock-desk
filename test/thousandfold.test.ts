import assert from "node:assert/strict";
import { test } from "node:test";
import type { Fact } from "../src/server/facts.ts";
import { atScale } from "../src/server/thousandfold.ts";

const fact = (accn: string, end: string, val: number): Fact => ({ start: `${end.slice(0, 4)}-01-01`, end, val, accn, filed: accn });
/** What the report `accn` gives as profit and average number of shares, beside the figures per share. */
const report = (rows: [accn: string, end: string, profit: number, shares: number][]) => ({ facts: { "us-gaap": {
  NetIncomeLoss: { units: { USD: rows.map(([accn, end, profit]) => fact(accn, end, profit)) } },
  WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: rows.map(([accn, end, , shares]) => fact(accn, end, shares)) } },
} } });
const vals = (data: object, facts: Fact[], splits: { date: string; ratio: number }[] = []) => atScale(data, facts, "USD", splits).map((f) => f.val);
const END = "2024-09-30", FILED = "2025-10-28";

test("figures per share filed many times too large are put right by the same report's profit and shares", () => {
  const as = (val: number, profit: number, shares: number) => vals(report([[FILED, END, profit, shares]]), [fact(FILED, END, val)]);
  // Bloom Energy, National Research, ArcelorMittal, and Taboola, whose number of shares has the same fault.
  assert.deepEqual(as(-60, -14_632_000, 227_957_000), [-0.06]);
  assert.deepEqual(as(50, 11_600_000, 22_396_000), [0.5]);
  assert.deepEqual(as(5_040_000, 5_149_000_000, 1_021_000_000), [5.04]);
  assert.deepEqual(as(220, 63_383_000, 290_505_359_000), [0.22]);
});

test("large figures that are right stay", () => {
  const as = (val: number, profit: number, shares: number) => vals(report([[FILED, END, profit, shares]]), [fact(FILED, END, val)]);
  assert.deepEqual(as(120, 384_000_000, 3_200_000), [120]);
  // Hardly any shares left after one reverse split upon another.
  assert.deepEqual(as(-5100, -7_650_000, 1500), [-5100]);
  assert.deepEqual(vals({}, [fact(FILED, END, 700)]), [700]);
});

test("without a number of shares another report's figure tells, and then counts for the rest of the report", () => {
  // Designer Brands, whose last quarter of the year stands nowhere else.
  const facts = [fact("2024-12-10", END, 0.24), fact("2025-03-24", END, 240), fact("2025-03-24", "2024-02-03", -520)];
  assert.deepEqual(vals({}, facts), [0.24, 0.24, -0.52]);
  // The shares were put together 1000:1 in between, so both are right.
  assert.deepEqual(vals({}, facts, [{ date: "2025-01-15", ratio: 0.001 }]), [0.24, 240, -520]);
});
