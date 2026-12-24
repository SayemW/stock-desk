import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { financials } from "../src/server/financials.ts";

const ENDS = ["2026-09-30", "2026-12-31"], FILED = ["2026-11-01", "2027-02-20"];

/** The fourth quarter of a company by the earnings per share and the average shares it filed for nine months and for the year. */
function fourth(eps: [number, number], shares: [number, number] | null, splits: { date: string; ratio: number }[] = []) {
  const of = (unit: string, vals: [number, number]) => ({ units: { [unit]: vals.map((val, i) => ({ start: "2026-01-01", end: ENDS[i]!, val, filed: FILED[i]!, accn: `r${i}`, form: i ? "10-K" : "10-Q" })) } });
  const data: CompanyFacts = { facts: { "us-gaap": { EarningsPerShareDiluted: of("USD/shares", eps), ...(shares && { WeightedAverageNumberOfSharesOutstandingBasic: of("shares", shares) }) } } };
  const quarter = financials(data, splits).quarters.find((q) => q.end === "2026-12-31")!;
  assert.equal(quarter.epsDerived, true);
  return Math.round(quarter.eps! * 100) / 100;
}

test("a loss after many shares were sold stays a loss in the fourth quarter", () => {
  // 10 million shares for nine months, 90 million in the last three: 30.16 million in the year. A loss of 30 million, and 39.2 in all.
  assert.equal(fourth([-3, -1.3], [10e6, 30.16e6]), -0.1);
});

test("with as many shares all year it's the plain difference, and without their number too", () => {
  assert.equal(fourth([3, 4.02], [10e6, 10e6]), 1.02);
  assert.equal(fourth([3, 4.02], null), 1.02);
});

test("a split between the two reports is no change in the shares", () => {
  assert.equal(fourth([3, 0.4], [10e6, 100e6], [{ date: "2026-12-01", ratio: 10 }]), 0.1);
});
