import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { financials } from "../src/server/financials.ts";

const ENDS = ["2026-09-30", "2026-12-31"], FILED = ["2026-11-01", "2027-02-20"];

/** The fourth quarter of a company by the earnings per share and the average shares it filed for nine months and for the year. */
function fourth(eps: [number, number], shares: [number, number] | null, splits: { date: string; ratio: number }[] = [], profit: Record<string, [number, number]> = {}) {
  const of = (unit: string, vals: [number, number]) => ({ units: { [unit]: vals.map((val, i) => ({ start: "2026-01-01", end: ENDS[i]!, val, filed: FILED[i]!, accn: `r${i}`, form: i ? "10-K" : "10-Q" })) } });
  const data: CompanyFacts = { facts: { "us-gaap": { EarningsPerShareDiluted: of("USD/shares", eps), ...(shares && { WeightedAverageNumberOfSharesOutstandingBasic: of("shares", shares) }),
    ...Object.fromEntries(Object.entries(profit).map(([tag, vals]) => [tag, of("USD", vals)])) } } };
  data.facts!["us-gaap"]!.EarningsPerShareDiluted!.units["USD/shares"]!.push({ start: "2026-07-01", end: ENDS[0]!, val: eps[0] / 3, filed: FILED[0]!, accn: "r0", form: "10-Q" });
  const quarter = financials(data, splits).quarters.find((q) => q.end === "2026-12-31")!;
  if (quarter.eps === null) return null;
  assert.equal(quarter.epsDerived, true);
  return Math.round(quarter.eps * 100) / 100;
}

test("a loss after many shares were sold stays a loss in the fourth quarter", () => {
  // 10 million shares for nine months, 90 million in the last three: 30.16 million in the year. A loss of 30 million, and 39.2 in all.
  assert.equal(fourth([-3, -1.3], [10e6, 30.16e6]), -0.1);
});

test("with as many shares all year it's the plain difference, and without their number too", () => {
  assert.equal(fourth([3, 4.02], [10e6, 10e6]), 1.02);
  assert.equal(fourth([3, 4.02], null), 1.02);
});

test("a number of shares given in thousands or millions is taken in the unit of the other one", () => {
  // As above, with one of the two in another unit: the nine months would count for nothing otherwise, and the quarter be a part of the year.
  for (const [nine, year] of [[10e3, 30.16e6], [10, 30.16e6], [10e6, 30.16e3], [10e6, 30.16e9]] as const) assert.equal(fourth([-3, -1.3], [nine, year]), -0.1, `${nine} and ${year}`);
  // A few founders' shares before the company was listed are no slip.
  assert.equal(fourth([-2000, -0.5], [100, 20e6]), -0.12);
});

test("a split between the two reports is no change in the shares", () => {
  assert.equal(fourth([3, 0.4], [10e6, 100e6], [{ date: "2026-12-01", ratio: 10 }]), 0.1);
});

test("a gain worked out for a quarter with a loss is left out, and the quarter keeps its place", () => {
  assert.equal(fourth([-3, -1.3], null, [], { NetIncomeLoss: [-90e6, -99e6] }), null);
  assert.equal(fourth([1.4, 1.82], null, [], { NetIncomeLoss: [19.9e6, 26.5e6], NetIncomeLossAvailableToCommonStockholdersBasic: [19.9e6, 19.7e6] }), 0.42, "but not where the profit has a gain under another name");
  assert.equal(fourth([1, 0.9], null, [], { NetIncomeLoss: [30e6, 31e6] }), -0.1, "after dividends on preferred shares a small profit can be a loss a share");
});

test("the shares of the year and of its first part are of one name, and as they stood when the year was filed", () => {
  const of = (unit: string, vals: [start: string, end: string, val: number, filed: string][]) => ({ units: { [unit]: vals.map(([start, end, val, filed]) => ({ start, end, val, filed, accn: filed, form: end === "2026-12-31" ? "10-K" : "10-Q" })) } });
  const nine = ["2026-01-01", "2026-09-30"] as const, year = ["2026-01-01", "2026-12-31"] as const;
  const eps = of("USD/shares", [[...nine, 1.55, "2026-11-01"], [...year, 2.38, "2027-02-20"]]);
  const last = (shares: Record<string, ReturnType<typeof of>>) => financials({ facts: { "us-gaap": { EarningsPerShareDiluted: eps, ...shares } } }, []).quarters.find((q) => q.end === "2026-12-31")!.eps!;
  const all = of("shares", [[...nine, 460e6, "2026-11-01"], [...year, 460e6, "2027-02-20"], [...nine, 460e3, "2027-11-01"]]);
  assert.equal(Math.round(last({ WeightedAverageNumberOfSharesOutstandingBasic: all }) * 100) / 100, 0.83, "given anew in thousands");
  const small = of("shares", [[...nine, 1.7e6, "2026-11-01"]]);
  assert.equal(Math.round(last({ WeightedAverageNumberOfSharesOutstandingBasic: small, WeightedAverageNumberOfDilutedSharesOutstanding: all }) * 100) / 100, 0.83, "a small class under the first name");
});
