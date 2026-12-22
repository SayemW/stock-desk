import assert from "node:assert/strict";
import { test } from "node:test";
import { announcedBy, companyOn, daysOut, historyOn } from "../src/shared/as-of.ts";
import type { Company, Period } from "../src/shared/types.ts";

const period = (end: string, announced: string | null = null, eps: number | null = 1): Period =>
  ({ start: "", end, eps, sales: 10, epsChange: 5, salesChange: 5, epsDerived: false, salesDerived: false, announced });

test("a period is out on the day it was announced, else when its report was filed", () => {
  const out = daysOut([period("2026-03-31", "2026-04-20"), period("2026-06-30")], [{ from: "2026-05-05", shares: 1 }, { from: "2026-08-19", shares: 2 }]);
  assert.deepEqual([...out.values()], ["2026-04-20", "2026-08-19"]);
});

test("a report about the period before doesn't bring the next one's figures early", () => {
  // The annual report amended on 30 April, and the quarter's own report on 12 May.
  const amended = daysOut([period("2025-12-31"), period("2026-03-31")],
    [{ from: "2026-03-01", shares: 1 }, { from: "2026-04-30", shares: 1 }, { from: "2026-05-12", shares: 1 }]);
  assert.deepEqual([...amended.values()], ["2026-03-01", "2026-05-15"]);
  // An annual report that came after the next quarter's end belongs to the year.
  const late = daysOut([period("2025-12-31"), period("2026-03-31")], [{ from: "2026-06-10", shares: 1 }, { from: "2026-07-20", shares: 1 }]);
  assert.deepEqual([...late.values()], ["2026-06-10", "2026-07-20"]);
});

test("an announcement right after the period's end, or the one of the period before, isn't its results", () => {
  const reports = [{ from: "2026-08-03", shares: 1 }, { from: "2026-11-16", shares: 1 }];
  assert.deepEqual([...daysOut([period("2026-06-30", "2026-07-06"), period("2026-09-30", "2026-10-12")], reports).values()], ["2026-08-14", "2026-10-12"]);
  assert.deepEqual([...daysOut([period("2026-06-30", "2026-10-13"), period("2026-09-30", "2026-10-13")], reports).values()], ["2026-10-13", "2026-11-16"]);
});

test("a guess for one period doesn't hold back the announcement of the next", () => {
  assert.deepEqual([...daysOut([period("2025-09-30"), period("2025-12-31", "2026-02-26")]).values()], ["2026-04-18", "2026-02-26"]);
});

test("a report later than 200 days counts when the reports before it are known", () => {
  assert.deepEqual([...daysOut([period("2025-12-31")], [{ from: "2025-11-10", shares: 1 }, { from: "2026-10-16", shares: 1 }]).values()], ["2026-10-16"]);
});

test("growth over years stays while its figure has nothing newer", () => {
  const salesOnly = { ...company, quarters: [...company.quarters, period("2026-06-30", "2026-07-20", null)] };
  assert.equal(companyOn(salesOnly, "2026-12-22").trailing?.eps?.now, 4);
});

test("without any day for it a period counts as out after 200 days", () => {
  assert.deepEqual([...daysOut([period("2025-12-31")]).values()], ["2026-07-19"]);
  assert.deepEqual([...daysOut([period("2025-12-31")], [{ from: "2027-01-15", shares: 1 }]).values()], ["2026-07-19"]);
});

const company: Company = {
  symbol: "X", sic: "", industry: "",
  quarters: [period("2025-09-30", "2025-10-20"), period("2025-12-31", "2026-02-01"), period("2026-03-31", "2026-04-20")],
  years: [period("2024-12-31", "2025-02-01"), period("2025-12-31", "2026-02-01")],
  trailing: { eps: { end: "2026-03-31", now: 4, then: 2, years: 3 }, sales: null },
  annuals: [{ end: "2024-12-31", netIncome: 1, equity: 9 }, { end: "2025-12-31", netIncome: 2, equity: 9 }],
  annual: { netIncome: 2, grossProfit: 3, operatingIncome: 3, equity: 9, operatingCashFlow: 1, longTermDebt: 0 },
  shares: 300,
  counts: [{ from: "2025-11-01", shares: 100 }, { from: "2026-02-15", shares: 200 }, { from: "2026-05-01", shares: 300 }],
};
const ends = (list: readonly { end: string }[] | undefined) => list?.map((p) => p.end);

test("nothing that came out later is left in a company", () => {
  const then = companyOn(company, "2026-01-31");
  assert.deepEqual(ends(then.quarters), ["2025-09-30"]);
  assert.deepEqual(ends(then.years), ["2024-12-31"]);
  assert.deepEqual(ends(then.annuals), ["2024-12-31"]);
  assert.equal(then.annual.netIncome, null);
  assert.equal(then.trailing?.eps, null);
  assert.equal(then.shares, 100);
  assert.deepEqual(then.counts, [{ from: "2025-11-01", shares: 100 }]);
});

test("figures count from the day they came out, and today everything is there", () => {
  const then = companyOn(company, "2026-02-01");
  assert.deepEqual(ends(then.quarters), ["2025-09-30", "2025-12-31"]);
  assert.equal(then.annual.netIncome, 2);
  assert.equal(then.shares, 100);
  assert.deepEqual(companyOn(company, "2026-12-22"), { ...company, trailing5: undefined });
});

test("a company whose dated share counts aren't stored has no count then", () => {
  assert.equal(companyOn({ ...company, counts: undefined }, "2026-12-22").shares, null);
});

test("prices and dividends stop at the day", () => {
  const bar = (time: string) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 });
  const history = { symbol: "X", bars: [bar("2026-01-30"), bar("2026-02-02"), bar("2026-02-03")], splits: [], firstTradeDate: null, fetchedAt: "",
    dividends: [{ date: "2026-01-30", amount: 1 }, { date: "2026-02-03", amount: 1 }] };
  const then = historyOn(history, "2026-02-02");
  assert.deepEqual(then.bars.map((b) => b.time), ["2026-01-30", "2026-02-02"]);
  assert.equal(then.dividends?.length, 1);
  assert.equal(historyOn(history, "2026-02-01").bars.length, 1);
});

test("an announcement after the day isn't known yet", () => {
  assert.equal(announcedBy("2026-04-20", "2026-04-19"), null);
  assert.equal(announcedBy("2026-04-20", "2026-04-20"), "2026-04-20");
  assert.equal(announcedBy(undefined, "2026-04-20"), null);
});
