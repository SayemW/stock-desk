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
  assert.deepEqual(sales({ ...bank, RevenuesNetOfInterestExpense: [null, 130, 111] }), [100, 110], "a total that differs isn't mixed in");
  assert.deepEqual(sales({ ...bank, Revenues: [95, 100, 110] }), [95, 100, 110]);
  assert.deepEqual(sales({ ...bank, Revenues: [140, 150, 160] }), [100, 110]);
});

test("a company with a small finance arm keeps its usual line", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [60, 61, 62], NoninterestIncome: [10, 10, 10], Revenues: [10000, 10100, 10200] }), [10000, 10100, 10200]);
});

test("one figure far too large, and none since, doesn't take a bank's sales away", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [14, 15, 16], NoninterestIncome: [4, 4, 4], Revenues: [1235, null, null] }), [18, 19, 20]);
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

test("a single slip in another line, or rent on the side, doesn't cut off a company's sales", () => {
  const usual = [950, 960, 970];
  assert.deepEqual(sales({ [FEES]: usual, RevenueFromContractWithCustomerIncludingAssessedTax: [107000, null, null] }), usual);
  assert.deepEqual(sales({ [FEES]: usual, RevenueFromContractWithCustomerIncludingAssessedTax: [null, null, 107000] }), usual, "nor one in the newest quarter");
  // The slip itself still stands where its line goes first.
  assert.deepEqual(sales({ [FEES]: usual, Revenues: [107000, null, null] }).slice(1), [960, 970]);
  assert.deepEqual(sales({ [FEES]: [0.1, 4, 0.1], OperatingLeaseLeaseIncome: [0.8, 0.8, 0.8], OperatingExpenses: [46, 51, 55] }), [0.1, 4, 0.1]);
});

test("utilities and lending funds have a line of their own", () => {
  assert.deepEqual(sales({ RegulatedOperatingRevenue: [7, 8, 9] }), [7, 8, 9]);
  assert.deepEqual(sales({ GrossInvestmentIncomeOperating: [4, 5, 6] }), [4, 5, 6]);
});

test("rent on the side isn't a company's sales, a landlord's is", () => {
  assert.deepEqual(sales({ OperatingLeaseLeaseIncome: [50, 52, 54], CostsAndExpenses: [1500, 1500, 1500] }), []);
  assert.deepEqual(sales({ OperatingLeaseLeaseIncome: [26, 26, 26], InterestExpenseOperating: [210, 212, 216] }), []);
  assert.deepEqual(sales({ OperatingLeaseLeaseIncome: [490, 495, 498], CostsAndExpenses: [380, 390, 1200] }), [490, 495, 498]);
});

test("a landlord's rent isn't mixed with the total, and goes on where that has ended", () => {
  assert.deepEqual(sales({ Revenues: [140, null, 160], OperatingLeaseLeaseIncome: [130, 135, 150] }), [140, 160]);
  assert.deepEqual(sales({ Revenues: [140, 145, null], OperatingLeaseLeaseIncome: [null, 135, 150] }), [140, 135, 150]);
});

test("a company that no longer reports like a bank isn't read as one", () => {
  const data = facts({ InterestIncomeExpenseNet: [5, null, null], NoninterestIncome: [1, null, null] });
  data.facts!["us-gaap"]!.NetIncomeLoss = { units: { USD: [{ start: "2028-01-01", end: "2028-03-31", val: 1, filed: "2028-05-01" }] } } as never;
  assert.deepEqual(salesOf(data, "USD"), []);
});

test("a company without any sales has none", () => {
  assert.deepEqual(sales({ NoninterestIncome: [1, 2, 3], ProfitLoss: [1, 2, 3] }), []);
});
