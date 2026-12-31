import assert from "node:assert/strict";
import { test } from "node:test";
import { beta, companyNumbers, withSharesDay } from "../src/shared/company-numbers.ts";
import { unsteadiness } from "../src/shared/measures.ts";
import { growthOver } from "../src/shared/periods.ts";
import type { Bar, Company, History } from "../src/shared/types.ts";

const today = Date.parse("2026-12-22");
const period = (end: string, eps: number, sales: number) => ({ end, eps, sales }) as Company["quarters"][number];
const company: Company = {
  symbol: "AAA", sic: "", industry: "", shares: 100,
  quarters: ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"].map((end, i) => ({ ...period(end, 1, 250), margin: 10 + i })),
  years: [period("2022-12-31", 1, 500), period("2023-12-31", 2, 600), period("2024-12-31", 1.5, 700), period("2025-12-31", 8, 1000)],
  annual: { netIncome: 100, grossProfit: 400, operatingIncome: null, equity: 500, operatingCashFlow: 120, longTermDebt: 250 },
};
const history: History = {
  symbol: "AAA", splits: [], firstTradeDate: null, fetchedAt: "",
  bars: [{ time: "2026-12-21", close: 40 } as Bar],
  dividends: [{ date: "2024-01-02", amount: 9 }, { date: "2026-06-01", amount: 1 }],
};

test("value, growth, margins and debt come from the last four quarters and the fiscal years", () => {
  const n = companyNumbers(company, history, [], false, today);
  assert.deepEqual(
    [n.marketValue, n.priceEarnings, n.priceSales, n.dividendYield, n.grossMargin, n.operatingMargin, n.netMargin, n.returnOnEquity, n.debtToEquity, n.beta],
    [4000, 10, 4, 2.5, 40, null, 13, 20, 0.5, null],
  );
  assert.ok(Math.abs(n.epsGrowth! - 100) < 1e-9);
  assert.deepEqual(n.yearsUp, { up: 2, of: 3 });
});

test("a receipt has no market value, and old figures say nothing", () => {
  const receipt = companyNumbers(company, history, [], true, today);
  assert.deepEqual([receipt.marketValue, receipt.shares, receipt.priceEarnings, receipt.priceSales], [null, null, null, null]);
  const later = companyNumbers(company, history, [], false, Date.parse("2029-01-01"));
  assert.deepEqual([later.priceEarnings, later.netMargin, later.epsGrowth], [null, null, null]);
});

test("figures in another currency aren't set against a price in dollars", () => {
  const n = companyNumbers({ ...company, currency: "EUR" }, history, [], false, today);
  assert.deepEqual([n.currency, n.priceEarnings, n.priceSales], ["EUR", null, null]);
  assert.deepEqual([n.marketValue, n.netMargin, n.returnOnEquity], [4000, 13, 20]);
});

test("without a recent quarter the after-tax margin is the last fiscal year's and says so, and there's none without that either", () => {
  const margin = (more: Partial<Company>) => { const { netMargin, isYearMargin } = companyNumbers({ ...company, ...more }, history, [], false, today); return [netMargin, isYearMargin]; };
  assert.deepEqual(margin({}), [13, undefined]);
  assert.deepEqual(margin({ quarters: [] }), [10, true], "one that reports by the year alone");
  assert.deepEqual(margin({ quarters: company.quarters.slice(0, 2) }), [10, true], "its latest quarter ended in March");
  const quarter = period("2026-09-30", 1, 250);
  assert.deepEqual(margin({ quarters: [{ ...quarter, sales: null }] }), [10, true], "its sales are missing");
  assert.deepEqual(margin({ quarters: [quarter] }), [10, true], "its profit is missing");
  assert.deepEqual(margin({ quarters: [{ ...quarter, sales: 0 }] }), [null, undefined], "a quarter without sales isn't filled with a year");
  assert.deepEqual(margin({ quarters: [], years: [period("2024-12-31", 1, 700)] }), [null, undefined], "too long ago");
});

test("beta is two for a stock that moves twice as far as the index", () => {
  let index = 100, stock = 100;
  const days = Array.from({ length: 300 }, (_, i) => {
    const change = i % 2 ? 0.01 : -0.008;
    index *= 1 + change;
    stock *= 1 + 2 * change;
    const time = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    return [{ time, close: stock } as Bar, { time, close: index } as Bar] as const;
  });
  assert.ok(Math.abs(beta(days.map((d) => d[0]), days.map((d) => d[1]))! - 2) < 1e-9);
});

test("a missing year isn't bridged, and a dividend still to come isn't counted", () => {
  const gap = { ...company, years: [period("2023-12-31", 1, 500), { end: "2024-12-31", eps: null, sales: null } as Company["years"][number], period("2025-12-31", 3, 900)] };
  const paid = { ...history, dividends: [{ date: "2027-01-10", amount: 2 }] };
  const n = companyNumbers(gap, paid, [], false, today);
  assert.deepEqual([n.yearsUp, n.dividendYield], [null, 0]);
});

test("three-year growth takes the last four quarters against the same four then", async () => {
  const { trailing } = await import("../src/server/financials.ts");
  const ends = ["03-31", "06-30", "09-30", "12-31"];
  const quarters = [2022, 2023, 2024, 2025].flatMap((y, i) => ends.map((d) => period(`${y}-${d}`, i + 1, 100 * 2 ** i)));
  assert.deepEqual(trailing(quarters, "eps"), { end: "2025-12-31", now: 16, then: 4, years: 3 });
  assert.deepEqual(trailing(quarters.slice(4), "sales"), { end: "2025-12-31", now: 3200, then: 800, years: 2 });
  assert.equal(trailing(quarters.toSpliced(14, 1), "eps"), null);
  assert.equal(trailing(quarters, "eps", [5]), null);
  const sixYears = [2020, 2021].flatMap((y) => ends.map((d) => period(`${y}-${d}`, 0.5, 50))).concat(quarters);
  assert.deepEqual(trailing(sixYears, "eps", [5]), { end: "2025-12-31", now: 16, then: 2, years: 5 });
  const n = companyNumbers({ ...company, trailing: { eps: null, sales: { end: "2026-09-30", now: 800, then: 100, years: 3 } } }, history, [], false, today);
  assert.ok(Math.abs(n.salesGrowth! - 100) < 1e-9);
  assert.deepEqual(n.byYear, { eps: true, sales: false });
});

test("quarters that add up to 0 give no P/E and no growth, whatever the computer's rounding leaves of them", () => {
  const quarters = company.quarters.map((q, i) => ({ ...q, eps: [-0.12, 0.04, 0.03, 0.05][i]! })), left = quarters.reduce((sum, q) => sum + q.eps, 0);
  assert.ok(left > 0 && left < 1e-9);
  const grown = (then: number, now: number) => ({ eps: { end: "2026-09-30", then, now, years: 3 }, sales: null });
  const n = (trailing: Company["trailing"]) => companyNumbers({ ...company, quarters, trailing }, history, [], false, today);
  assert.deepEqual([n(grown(left, 1)).priceEarnings, n(grown(left, 1)).epsGrowth, n(grown(1, left)).epsGrowth], [null, null, null]);
  assert.equal(growthOver({ ...company, trailing: grown(left, 1) }, "eps", 3, today), null);
  assert.equal(growthOver({ ...company, trailing: grown(1, left) }, "eps", 3, today), -1, "all of it lost");
  // Only losses until then: not a profit, so nothing says how steady earnings are.
  const long = Array.from({ length: 24 }, (_, i) => period(new Date(Date.UTC(2020, 12 + 3 * i, 0)).toISOString().slice(0, 10), -1, 1)).concat(quarters);
  assert.equal(long.length, 28);
  assert.equal(unsteadiness(long), null);
});

test("the number of shares says which day it's from: that of the report, or Yahoo's own where SEC has none that can be used", () => {
  const counts = [{ from: "2026-08-03", shares: 90 }, { from: "2026-11-02", shares: 100 }], yahoo = { shares: 95, day: "2026-09-30" };
  const day = (more: Partial<Company>, count: typeof yahoo | null = yahoo, receipt = false) =>
    withSharesDay(companyNumbers({ ...company, ...more }, history, [], receipt, today), { counts, ...more }, count).sharesDay;
  assert.deepEqual(day({ counts }), { day: "2026-11-02" });
  assert.deepEqual(day({ counts, shares: 95 }), { day: "2026-09-30", isYahoo: true });
  // Without a number, or with one that nobody gives a day for, nothing is said.
  assert.deepEqual([day({ counts, shares: null }), day({ counts }, yahoo, true), day({ counts: [] }, null)], [undefined, undefined, undefined]);
});
