import test from "node:test";
import assert from "node:assert/strict";
import { companyRatings, letter } from "../src/shared/company-ratings.ts";
import type { Company, Period } from "../src/shared/types.ts";

function stock(symbol: string, value: number): Company {
  const period: Period = {
    start: "2025-01-01", end: "2025-12-31", sales: 100, eps: 1, salesChange: -value,
    epsChange: value, epsDerived: false, salesDerived: false, announced: null,
  };
  return {
    symbol, sic: "", industry: "", years: [period], shares: null,
    quarters: [{ ...period, epsChange: -value }, { ...period, start: "2025-10-01" }],
    annual: { netIncome: value, equity: 50, grossProfit: null, operatingIncome: null,
      operatingCashFlow: null, longTermDebt: null },
  };
}

test("latest quarterly growth and annual ratios rank independently, including losses", () => {
  const a = stock("A", 10), b = stock("B", 20), c = stock("C", -5);
  b.annual.equity = 200;
  const { ranks } = companyRatings([a, b, c], "2026-03-01");
  assert.deepEqual(ranks.A, { earnings: 50, sales: 50, margin: 50, roe: 99 });
  assert.deepEqual(ranks.B, { earnings: 99, sales: 1, margin: 99, roe: 50 });
  assert.equal(ranks.C.roe, 1);
});

test("missing growth, nonpositive equity and zero sales affect only the relevant metric", () => {
  const a = stock("A", 10), b = stock("B", 10), c = stock("C", 30);
  c.annual.equity = -1;
  c.years[0].sales = 0;
  c.quarters[1].epsChange = null;
  const { ranks, counts } = companyRatings([a, b, c], "2026-03-01");
  assert.deepEqual(counts, { earnings: 2, sales: 3, margin: 2, roe: 2 });
  assert.deepEqual(ranks.C, { earnings: null, sales: 1, margin: null, roe: null });
  assert.equal(ranks.A.earnings, 50);
});

test("letter boundaries and unrated values", () => {
  assert.deepEqual([null, 20, 21, 40, 41, 60, 61, 80, 81].map(letter),
    ["—", "E", "D", "D", "C", "C", "B", "B", "A"]);
});

test("exclude stale periods independently and skip empty annual placeholders", () => {
  const stocks = [stock("A", 10), stock("B", 20)];
  for (const stock of stocks) {
    stock.years.push({ ...stock.years[0], end: "2026-12-31", sales: null, eps: null });
  }
  function after(days: number) {
    const day = new Date(Date.UTC(2025, 11, 31 + days)).toISOString().slice(0, 10);
    return companyRatings(stocks, day).counts;
  }
  assert.deepEqual(after(200), { earnings: 2, sales: 2, margin: 2, roe: 2 });
  assert.deepEqual(after(201), { earnings: 0, sales: 0, margin: 2, roe: 2 });
  assert.equal(after(550).margin, 2);
  assert.deepEqual(after(551), { earnings: 0, sales: 0, margin: 0, roe: 0 });
  assert.equal(after(-1).earnings, 0);
});
