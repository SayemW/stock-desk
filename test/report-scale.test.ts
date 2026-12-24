import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts, Fact } from "../src/server/facts.ts";
import { reportsAtScale } from "../src/server/report-scale.ts";

const AMOUNTS = { Revenues: 32_000_000, CostOfRevenue: 22_000_000, GrossProfit: 10_000_000, OperatingExpenses: 14_000_000, IncomeTaxExpenseBenefit: 2_300_000, NetIncomeLoss: -6_600_000 };
const SHARES = 6_000;
/** Reports on one year each and the one before, their amounts so many times what they were. */
function company(times: readonly number[], perShare: readonly number[] = times.map(() => 1)): CompanyFacts {
  const facts = (val: (i: number) => number): Fact[] => times.flatMap((_, i) => [i, i - 1].map((year) => ({ start: `${2023 + year}-01-01`, end: `${2023 + year}-12-31`, val: val(i), filed: `${2024 + i}-04-01`, accn: `r${i}`, form: "20-F" })));
  const of = (unit: string, list: Fact[]) => ({ units: { [unit]: list } });
  return { facts: { "us-gaap": {
    ...Object.fromEntries(Object.entries(AMOUNTS).map(([tag, val]) => [tag, of("USD", facts((i) => val * times[i]!))])),
    EarningsPerShareBasic: of("USD/shares", facts((i) => (AMOUNTS.NetIncomeLoss / SHARES) * perShare[i]!)),
    WeightedAverageNumberOfSharesOutstandingBasic: of("shares", facts(() => SHARES)),
  } } };
}
const sales = (data: CompanyFacts) => reportsAtScale(data, "USD").facts!["us-gaap"]!.Revenues!.units.USD!.map((f) => f.val / AMOUNTS.Revenues);

test("a report filed wholly a thousand times too large or too small is put right, its year alone in it too", () => {
  assert.deepEqual(sales(company([1, 1, 1000])), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(sales(company([1, 1, 0.001])), [1, 1, 1, 1, 1, 1]);
  const right = reportsAtScale(company([1, 1, 1000]), "USD").facts!["us-gaap"]!;
  assert.equal(right.EarningsPerShareBasic!.units["USD/shares"]!.at(-1)!.val, -1100, "earnings per share stay as filed");
  assert.equal(right.WeightedAverageNumberOfSharesOutstandingBasic!.units.shares!.at(-1)!.val, SHARES);
});

test("of reports that differ, those that fit their own earnings per share are the right ones", () => {
  assert.deepEqual(sales(company([1000, 1000, 1])), [1000, 1000, 1000, 1000, 1, 1], "a report that agrees with another is left");
  assert.deepEqual(sales(company([1000, 1])), [1, 1, 1, 1]);
  assert.deepEqual(sales(company([1, 1000], [1, 1000])), [1, 1, 1000, 1000], "nothing tells");
});

test("facts that are right come back untouched", () => {
  const data = company([1, 1, 1]);
  assert.equal(reportsAtScale(data, "USD"), data);
});
