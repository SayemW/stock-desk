import test from "node:test";
import assert from "node:assert/strict";
import { businessFigures, companyRatings } from "../src/shared/company-ratings.ts";
import type { Company, Period } from "../src/shared/types.ts";

const quarterEnds = ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const period = (end: string, more: Partial<Period> = {}) => ({ end, eps: null, sales: null, salesChange: null, ...more }) as Period;
/** `level` is its margin, return on equity and change in sales, all in percent. */
function stock(symbol: string, level: number): Company {
  return {
    symbol, sic: "", industry: "", shares: null,
    quarters: quarterEnds.map((end) => period(end, { sales: 100, salesChange: level, margin: level })),
    years: [period("2025-12-31", { sales: 400, salesChange: level })],
    annual: { netIncome: level, equity: 100, grossProfit: null, operatingIncome: null, operatingCashFlow: null, longTermDebt: null },
  };
}
const today = Date.parse("2026-12-22");

test("the business figures are means of four quarters and five years, and the latest year's", () => {
  const c = stock("A", 10);
  c.quarters[3] = period("2026-09-30", { sales: 100, salesChange: 30, margin: null });
  c.quarters.unshift(period("2025-09-30", { sales: 100, salesChange: 900, margin: 900 }));
  c.years = [100, 200, 400, 800, 1600, 3200].map((sales, i) => period(`${2020 + i}-12-31`, { sales, salesChange: 100 }));
  c.annuals = [[1, 10], [5, 10], [3, 0], [null, 10]].map(([netIncome, equity], i) => ({ end: `${2022 + i}-12-31`, netIncome: netIncome!, equity: equity! }));
  assert.deepEqual(businessFigures(c, today), { roe: 0.1, roe5: 0.3, margin: 10, salesQuarters: 15, salesYear: 100, sales3: 1, sales5: 1 });
});

test("without margins by the quarter the year's is taken, and old figures aren't", () => {
  const c = stock("A", 10);
  for (const q of c.quarters) delete q.margin;
  assert.equal(businessFigures(c, today).margin, 2.5);
  const old = businessFigures(c, Date.parse("2028-01-01"));
  assert.ok(Object.values(old).every((x) => x === null));
  assert.equal(businessFigures({ ...c, annual: { ...c.annual, equity: -1 } }, today).roe, null);
});

test("five companies get a letter each, and earnings go from 1 to 99", () => {
  const stocks = [3, 1, 5, 2, 4].map((n) => stock(`S${n}`, 10 * n));
  const eps = (now: number) => ["2025-09-30", "2026-09-30"].map((end, i) => period(end, { eps: i ? now : 1 }));
  stocks[0]!.quarters = eps(2);
  stocks[1]!.quarters = eps(3);
  const { ranks, counts, unrated } = companyRatings(stocks, "2026-12-22");
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => ranks[`S${n}`]!.business).join(""), "EDCBA");
  assert.deepEqual([ranks.S3!.earnings, ranks.S1!.earnings, ranks.S5!.earnings], [1, 50, null]);
  assert.deepEqual(counts, { earnings: 2, business: 5 });
  assert.match(unrated.S5!, /no earnings per share/);
  assert.throws(() => companyRatings([stocks[0]!, stocks[0]!], "2026-12-22"), /Duplicate/);
});

test("a blank-check company gets no rating, and nobody is placed against it", () => {
  const stocks = [3, 2, 9].map((now, i) => ({ ...stock(`S${i}`, 10), quarters: ["2025-09-30", "2026-09-30"].map((end, k) => period(end, { eps: k ? now : 1 })) }));
  const { ranks, counts, unrated } = companyRatings(stocks, "2026-12-22", undefined, new Set(["S2"])), without = companyRatings(stocks.slice(0, 2), "2026-12-22");
  assert.deepEqual([ranks.S0!.earnings, ranks.S1!.earnings, ranks.S2!.earnings, counts.earnings], [without.ranks.S0!.earnings, without.ranks.S1!.earnings, null, 2]);
  assert.deepEqual([ranks.S0!.business, ranks.S1!.business, ranks.S2!.business, counts.business], [without.ranks.S0!.business, without.ranks.S1!.business, null, 2]);
  assert.match(unrated.S2!, /blank-check/);
});

test("strong quarters alone, without growth over three years, don't make the best earnings", () => {
  const ends = ["2022-12-31", "2023-12-31", "2024-12-31", "2025-12-31"];
  /** With EPS of `now` in the latest quarter against 1, and of `then` three fiscal years ago against 4. */
  const company = (symbol: string, now: number, then: number): Company => ({
    ...stock(symbol, 10),
    quarters: ["2025-09-30", "2026-09-30"].map((end, i) => period(end, { eps: i ? now : 1 })),
    years: ends.map((end, i) => period(end, { eps: i === 3 ? 4 : then })),
  });
  const { ranks } = companyRatings([company("STEADY", 2, 1), company("SLOWER", 1.5, 2), company("LOSS", 3, -1)], "2026-12-22");
  assert.ok(ranks.LOSS!.earnings! < ranks.STEADY!.earnings!);
});

test("only a company with a rating says that it goes by adjusted earnings", () => {
  const company = (symbol: string, year: number): Company => ({
    ...stock(symbol, 10),
    quarters: [year - 1, year].map((y) => period(`${y}-09-30`, { eps: 1 })),
    adjusted: { quarters: [{ end: `${year}-09-30`, now: 2, before: 1 }], growth: null },
  });
  const { ranks, unrated } = companyRatings([company("NEW", 2026), company("OLD", 2025)], "2026-12-22", true);
  assert.deepEqual(ranks.NEW!.adjusted, ["latest"]);
  assert.match(unrated.OLD!, /200 days old/);
  assert.equal(ranks.OLD!.adjusted, undefined);
});
