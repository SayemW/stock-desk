import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { financials } from "../src/server/financials.ts";

interface Filed { eps: [number, number]; profit: [number, number]; basic: [number, number]; diluted?: [number, number]; common?: [number, number] }
const ENDS = ["2026-09-30", "2026-12-31"], FILED = ["2026-11-01", "2027-02-20"];

/** The fourth quarter of a company by what it filed for nine months and for the year. */
function fourth({ eps, profit, basic, diluted = basic, common = profit }: Filed, splits: { date: string; ratio: number }[] = []) {
  const of = (unit: string, vals: [number, number]) => ({ units: { [unit]: vals.map((val, i) => ({ start: "2026-01-01", end: ENDS[i]!, val, filed: FILED[i]!, accn: `r${i}`, form: i ? "10-K" : "10-Q" })) } });
  const data: CompanyFacts = { facts: { "us-gaap": { EarningsPerShareDiluted: of("USD/shares", eps), NetIncomeLoss: of("USD", profit), NetIncomeLossAvailableToCommonStockholdersBasic: of("USD", common),
    WeightedAverageNumberOfSharesOutstandingBasic: of("shares", basic), WeightedAverageNumberOfDilutedSharesOutstanding: of("shares", diluted) } } };
  data.facts!["us-gaap"]!.EarningsPerShareDiluted!.units["USD/shares"]!.push({ start: "2026-07-01", end: ENDS[0]!, val: eps[0] / 3, filed: FILED[0]!, accn: "r0", form: "10-Q" });
  const quarter = financials(data, splits).quarters.find((q) => q.end === "2026-12-31")!;
  if (quarter.eps === null) return null;
  assert.equal(quarter.epsDerived, true);
  return Math.round(quarter.eps! * 100) / 100;
}

test("a loss after shares were sold stays a loss in the fourth quarter", () => {
  // 10 million shares for nine months, 90 million in the last three: 30 million in the year.
  assert.equal(fourth({ eps: [-3, -1.3], profit: [-30e6, -39e6], basic: [10e6, 30.16e6] }), -0.1);
});

test("with about as many shares all year, the quarter is the difference", () => {
  assert.equal(fourth({ eps: [3, 4.02], profit: [30e6, 40.3e6], basic: [10e6, 10.02e6] }), 1.02);
});

test("a split between the two reports is no move", () => {
  assert.equal(fourth({ eps: [3, 0.4], profit: [30e6, 40e6], basic: [10e6, 100e6] }, [{ date: "2026-12-01", ratio: 10 }]), 0.1);
});

test("what may become shares counts beside a profit", () => {
  // 10 million shares, then 20 million, and a tenth more that may come.
  assert.equal(fourth({ eps: [1, 1.45], profit: [11e6, 19.96e6], basic: [10e6, 12.52e6], diluted: [11e6, 13.77e6] }), 0.41);
});

test("where the shares aren't those of the earnings per share, the difference stays", () => {
  assert.equal(fourth({ eps: [-3, -4.3], profit: [-90e6, -99e6], basic: [10e6, 30.16e6] }), -1.3, "a profit of another kind");
  assert.equal(fourth({ eps: [1, 1.2], profit: [20e6, 36e6], basic: [10e6, 15e6], diluted: [20e6, 30e6] }), 0.2, "two kinds of owners");
});

test("a gain worked out for a quarter with a loss is left out, and the quarter keeps its place", () => {
  assert.equal(fourth({ eps: [-3, -1.3], profit: [-90e6, -99e6], basic: [10e6, 30.16e6] }), null);
  assert.equal(fourth({ eps: [1.4, 1.82], profit: [19.9e6, 26.5e6], common: [19.9e6, 19.7e6], basic: [10e6, 10e6] }), 0.42, "but not where another figure of the profit is a gain");
  assert.equal(fourth({ eps: [1, 0.9], profit: [30e6, 31e6], basic: [10e6, 10e6] }), -0.1, "after dividends on preferred shares a small profit can be a loss a share");
});
