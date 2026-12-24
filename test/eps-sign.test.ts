import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { financials } from "../src/server/financials.ts";

const SHARES = 100e6;
const DAYS = [["2026-01-01", "2026-03-31"], ["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"], ["2026-01-01", "2026-09-30"], ["2026-01-01", "2026-12-31"]] as const;

/** Earnings per share of three quarters, nine months and the year, as they come out of what a company filed: per share, its profit and the profit before tax. */
function shown(eps: number[], profit: number[], beforeTax: (number | null)[] = profit, splits: { date: string; ratio: number }[] = []) {
  const of = (unit: string, vals: (number | null)[]) => ({ units: { [unit]: vals.flatMap((val, i) => (val === null ? [] : [{ start: DAYS[i]![0], end: DAYS[i]![1], val, filed: "2027-02-20", accn: "r", form: "10-K" }])) } });
  const data: CompanyFacts = { facts: { "us-gaap": { EarningsPerShareDiluted: of("USD/shares", eps), NetIncomeLoss: of("USD", profit),
    IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest: of("USD", beforeTax),
    WeightedAverageNumberOfDilutedSharesOutstanding: of("shares", eps.map(() => SHARES)) } } };
  const { quarters, years } = financials(data, splits);
  return { quarters: quarters.map((q) => (q.eps === null ? null : Math.round(q.eps * 100) / 100)), year: years[0]!.eps };
}

test("a loss per share filed without its minus gets it, and the fourth quarter with it", () => {
  assert.deepEqual(shown([0.1, 0.2, 0.3, 0.6, 1], [-10e6, -20e6, -30e6, -60e6, -100e6]), { quarters: [-0.1, -0.2, -0.3, -0.4], year: -1 });
});

test("gains and losses filed right stay as they are", () => {
  assert.deepEqual(shown([0.1, -0.2, 0.3, 0.2, 0.6], [10e6, -20e6, 30e6, 20e6, 60e6]), { quarters: [0.1, -0.2, 0.3, 0.4], year: 0.6 });
});

test("it holds after a split too", () => {
  const { quarters, year } = shown([0.1, 0.2, 0.3, 0.6, 1], [-10e6, -20e6, -30e6, -60e6, -100e6], undefined, [{ date: "2027-03-01", ratio: 0.1 }]);
  assert.deepEqual({ quarters, year }, { quarters: [-1, -2, -3, -4], year: -10 });
});

test("another figure a share, just as large as one loss by chance, is no loss", () => {
  // A lender's income from its loans, beside what it lost in all.
  assert.deepEqual(shown([0.42, 0.42, 0.42, 1.26, 1.68], [-42e6, 20e6, 11e6, -11e6, 90e6]).quarters.slice(0, 3), [0.42, 0.42, 0.42]);
});

test("where the profit itself was filed with the wrong sign, the gain a share stays", () => {
  assert.equal(shown([0.1, 0.2, 0.3, 0.6, 1], [10e6, -20e6, 30e6, 60e6, 100e6], [13e6, 26e6, 39e6, 78e6, 130e6]).quarters[1], 0.2);
});

test("a loss that no second figure bears out turns nothing", () => {
  const { quarters, year } = shown([0.1, 0.2, 0.3, 0.6, 1], [10e6, 20e6, 30e6, 60e6, -100e6], []);
  assert.deepEqual({ quarters: quarters.slice(0, 3), year }, { quarters: [0.1, 0.2, 0.3], year: 1 });
});

test("after a reverse split a cent is a cent of the time it was filed", () => {
  const { quarters, year } = shown([0.01, 0.01, 0.01, 0.03, 0.04], [-1e6, -1.2e6, -0.8e6, -3e6, -4e6], undefined, [{ date: "2027-03-01", ratio: 0.001 }]);
  assert.deepEqual({ quarters, year }, { quarters: [-10, -10, -10, -10], year: -40 });
});

test("where only the year is turned, the fourth quarter isn't taken from it", () => {
  const profit = [-10e6, -20e6, -30e6, -60e6, -100e6];
  for (const nineMonths of [null, 60e6]) {
    const { quarters, year } = shown([0.1, 0.2, 0.3, 0.6, 1], profit, [-10e6, -20e6, -30e6, nineMonths, -100e6]);
    assert.equal(year, -1);
    assert.ok(!quarters.some((eps) => eps !== null && Math.abs(eps) > 0.4), `${quarters}`);
    assert.ok(!quarters.includes(0.4) && !quarters.includes(-1.6), `${quarters}`);
  }
});
