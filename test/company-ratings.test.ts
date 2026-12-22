import test from "node:test";
import assert from "node:assert/strict";
import { companyRatings } from "../src/shared/company-ratings.ts";
import { letter } from "../src/shared/formulas.ts";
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

const quarter = (end: string, eps: number) => ({ end, eps, sales: null, salesChange: null }) as Period;

test("the earnings score is ranked with the rest", () => {
  const stocks = [1.1, 3, 2].map((now, i) => ({ ...stock(`S${i}`, 1), years: [], quarters: [quarter("2025-09-30", 1), quarter("2026-09-30", now)] }));
  const { ranks, counts, unrated } = companyRatings([...stocks, stock("NEW", 1)], "2026-12-22");
  assert.deepEqual(["S0", "S1", "S2", "NEW"].map((s) => ranks[s]!.earnings), [1, 99, 50, null]);
  assert.equal(counts.earnings, 3);
  assert.match(unrated.NEW!, /over 200 days old/);
});

test("latest quarterly growth and annual ratios rank independently, including losses", () => {
  const a = stock("A", 10), b = stock("B", 20), c = stock("C", -5);
  b.annual.equity = 200;
  const { ranks } = companyRatings([a, b, c], "2026-03-01");
  assert.deepEqual(ranks.A, { earnings: null, sales: 50, margin: 50, roe: 99 });
  assert.deepEqual(ranks.B, { earnings: null, sales: 1, margin: 99, roe: 50 });
  assert.equal(ranks.C.roe, 1);
});

test("missing growth, nonpositive equity and zero sales affect only the relevant metric", () => {
  const a = stock("A", 10), b = stock("B", 10), c = stock("C", 30);
  c.annual.equity = -1;
  c.years[0].sales = 0;
  const { ranks, counts } = companyRatings([a, b, c], "2026-03-01");
  assert.deepEqual(counts, { earnings: 0, sales: 3, margin: 2, roe: 2 });
  assert.deepEqual(ranks.C, { earnings: null, sales: 1, margin: null, roe: null });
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
  assert.deepEqual(after(200), { earnings: 0, sales: 2, margin: 2, roe: 2 });
  assert.deepEqual(after(201), { earnings: 0, sales: 0, margin: 2, roe: 2 });
  assert.equal(after(550).margin, 2);
  assert.deepEqual(after(551), { earnings: 0, sales: 0, margin: 0, roe: 0 });
  assert.equal(after(-1).earnings, 0);
});
