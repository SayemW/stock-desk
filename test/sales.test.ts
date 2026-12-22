import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { salesOf } from "../src/server/sales.ts";

const QUARTERS = [["2026-01-01", "2026-03-31"], ["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"]] as const;

/** Each line's value per quarter; null where a quarter lacks it. */
const facts = (lines: Record<string, (number | null)[]>) =>
  ({ facts: { "us-gaap": Object.fromEntries(Object.entries(lines).map(([tag, values]) => [tag, { units: { USD: values.flatMap((val, i) =>
    val === null ? [] : [{ start: QUARTERS[i]![0], end: QUARTERS[i]![1], val, filed: "2026-11-01" }]) } }])) } }) as unknown as CompanyFacts;
const sales = (lines: Record<string, (number | null)[]>) =>
  salesOf(facts(lines), "USD").sort((a, b) => a.end.localeCompare(b.end)).map((v) => v.val);

const FEES = "RevenueFromContractWithCustomerExcludingAssessedTax";

test("a bank's sales are its net interest and other income, not its fees", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [800, 810, 820], NoninterestIncome: [200, 190, -20], [FEES]: [50, 51, 52] }), [1000, 1000, 800]);
});

test("net interest income is read under its newer name too", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [80, null, null], InterestRevenueExpenseNet: [null, 81, 82], NoninterestIncome: [20, 20, 20] }), [100, 101, 102]);
});

test("a bank's own total goes before the sum, and an older period comes only from a line that is the same", () => {
  const bank = { InterestIncomeExpenseNet: [null, 80, 90], NoninterestIncome: [null, 20, 20] };
  assert.deepEqual(sales({ ...bank, RevenuesNetOfInterestExpense: [null, null, 111] }), [100, 111]);
  assert.deepEqual(sales({ ...bank, Revenues: [95, 100, 110] }), [95, 100, 110]);
  assert.deepEqual(sales({ ...bank, Revenues: [140, 150, 160] }), [100, 110]);
});

test("a company that reported like a bank only long ago keeps its usual line", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [5, null, null], NoninterestIncome: [1, null, null], Revenues: [30, 31, 32] }), [30, 31, 32]);
});

test("a line of a small part of the company gives way to the whole", () => {
  assert.deepEqual(sales({ Revenues: [1, 1, 2], [FEES]: [100, 110, 120] }), [100, 110, 120]);
  assert.deepEqual(sales({ OperatingLeaseLeaseIncome: [390, 391, 392], [FEES]: [3, 4, 5] }), [390, 391, 392]);
});

test("one quarter with a large loss on hedges is still the total", () => {
  assert.deepEqual(sales({ Revenues: [100, 20, 110], [FEES]: [105, 100, 105] }), [100, 20, 110]);
});

test("utilities and lending funds have a line of their own", () => {
  assert.deepEqual(sales({ RegulatedOperatingRevenue: [7, 8, 9] }), [7, 8, 9]);
  assert.deepEqual(sales({ GrossInvestmentIncomeOperating: [4, 5, 6] }), [4, 5, 6]);
});

test("a company without any sales has none", () => {
  assert.deepEqual(sales({ NoninterestIncome: [1, 2, 3], ProfitLoss: [1, 2, 3] }), []);
});
