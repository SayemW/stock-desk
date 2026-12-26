import assert from "node:assert/strict";
import { test } from "node:test";
import { shortFigures } from "../src/shared/older-figures.ts";
import { companyFrom, countOn, figuresFrom, filedBeside, pastCompany, pastFigures, type CompanyFile } from "../src/shared/past-company.ts";
import { withAdjusted } from "../src/shared/shown-eps.ts";
import type { AdjustedEps, AdjustedQuarter, Company, Financials, Period, YahooCount } from "../src/shared/types.ts";

const NO_ANNUAL = { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null };
const ENDS = ["2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const OUT = ["2025-08-05", "2025-11-05", "2026-02-05", "2026-05-05", "2026-08-05", "2026-11-05"];
const quarter = (i: number, eps: number | null, more: Partial<Period> = {}): Period =>
  ({ start: "", end: ENDS[i]!, eps, epsChange: null, sales: 1e9, salesChange: 5, margin: 10, epsDerived: false, salesDerived: false, announced: OUT[i]!, ...more });
const company = (quarters: Period[], more: Partial<Company> = {}): Company =>
  ({ symbol: "AAA", sic: "", industry: "", annual: NO_ANNUAL, shares: null, years: [], quarters, ...more });
/** As `figuresOf` makes it for the night. */
function fileFrom(filed: Company, yahooCount?: YahooCount, adjusted: AdjustedEps | null = null): CompanyFile {
  const own = companyFrom(filed, yahooCount), under = filedBeside(filed, own);
  return { company: withAdjusted(own, adjusted), older: shortFigures({ quarters: [], years: [] }), ...(under && { filed: under }), ...(yahooCount && { yahooCount }) };
}
const all = (filed: Company): Financials => ({ quarters: filed.quarters, years: filed.years, note: null, missing: [] });
const epsOf = (figures: { quarters: Pick<Period, "eps">[] } | null) => figures!.quarters.map((q) => q.eps);

test("Yahoo's count is used from the day it can have been out until it is too old", () => {
  const count = { shares: 5e7, day: "2026-06-30" };
  assert.deepEqual(["2026-08-13", "2026-08-14", "2027-11-12", "2027-11-13"].map((day) => countOn(count, day)), [null, 5e7, 5e7, null]);
  assert.equal(countOn(null, "2026-08-14"), null);
});

test("a past day has the market value that Yahoo's count gives", () => {
  const file = fileFrom(company(ENDS.map((_, i) => quarter(i, 1))), { shares: 5e7, day: "2026-06-30" });
  assert.deepEqual(["2026-08-10", "2026-09-10"].map((day) => pastCompany(file, day)!.shares), [null, 5e7]);
});

test("where SEC has a count, Yahoo's stays out, on the day of the count too", () => {
  const counts = [{ from: "2026-08-06", shares: 9e7 }], file = fileFrom(company(ENDS.map((_, i) => quarter(i, 1)), { shares: 9e7, counts }), { shares: 5e7, day: "2026-03-31" });
  assert.deepEqual(["2026-08-05", "2026-08-06"].map((day) => pastCompany(file, day)!.shares), [5e7, 9e7]);
});

test("a count filed in thousands is put right on an early day too, when few quarters were known", () => {
  // Each quarter earned 1.00 on 100 million shares; the counts were filed in thousands.
  const filed = company(ENDS.map((_, i) => quarter(i, 1)), { shares: 1.02e5, counts: OUT.map((from, i) => ({ from, shares: 1e5 + 400 * i })) }), file = fileFrom(filed);
  for (const [day, shares] of [["2025-08-06", 1e8], ["2025-11-06", 1.004e8], ["2026-11-06", 1.02e8]] as const) {
    assert.deepEqual([companyFrom(filed, null, day).shares, pastCompany(file, day)!.shares], [shares, shares], day);
  }
});

test("a figure that was filed then is shown, also where estimates stand in its place today", () => {
  // The last two quarters came without earnings per share, so all are estimates now.
  const filed = company(ENDS.map((_, i) => quarter(i, i < 4 ? 0.9 : null)), { shares: 1e8, counts: OUT.map((from) => ({ from, shares: 1e8 })) }), file = fileFrom(filed);
  assert.deepEqual([epsOf(file.company!), epsOf(file.filed!)], [[1, 1, 1, 1, 1, 1], [0.9, 0.9, 0.9, 0.9]]);
  for (const [day, eps] of [["2026-05-06", [0.9, 0.9, 0.9, 0.9]], ["2026-11-06", [1, 1, 1, 1, 1, 1]]] as const) {
    assert.deepEqual([epsOf(pastCompany(file, day)), epsOf(pastFigures(file, day))], [eps, eps], day);
    assert.deepEqual(pastFigures(file, day)!.quarters, figuresFrom(all(filed), filed, null, day).quarters, day);
  }
});

test("an estimate goes by the shares of then", () => {
  const filed = company(ENDS.map((_, i) => quarter(i, null)), { shares: 2e8, counts: OUT.map((from, i) => ({ from, shares: i < 5 ? 1e8 : 2e8 })) });
  assert.deepEqual([epsOf(pastCompany(fileFrom(filed), "2026-08-06")), epsOf(pastCompany(fileFrom(filed), "2026-11-06"))], [[1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 0.5]]);
});

test("adjusted earnings and the growth by them count from their release on", () => {
  const said = (i: number, now: number, before: number | null): AdjustedQuarter => ({ end: ENDS[i]!, filed: i === 5 ? "2026-12-05" : OUT[i]!, now, before, filing: "", how: "" });
  const filed = company(ENDS.map((_, i) => quarter(i, 0.3)), { trailing: { eps: { end: ENDS[5]!, now: 0.75, then: 0.5, years: 3 }, sales: null } });
  const growth = { end: ENDS[5]!, now: 1.98, then: 1.5, how: "" };
  // Also where the release gave the quarter without the one a year before.
  for (const before of [0.5, null]) {
    const adjusted: AdjustedEps = { quarters: [said(5, 0.6, before), said(4, 0.5, 0.4)], older: [], years: [], growth }, file = fileFrom(filed, undefined, adjusted);
    for (const [day, now, last] of [["2026-12-04", 0.75, 0.3], ["2026-12-05", 1.98, before === null ? 0.3 : 0.6]] as const) {
      const then = pastCompany(file, day)!;
      assert.deepEqual([then.trailing!.eps!.now, then.quarters.at(-1)!.eps, then.quarters.at(-2)!.eps], [now, last, 0.5], day);
      assert.deepEqual(then, withAdjusted(companyFrom(filed, null, day), adjusted, day), day);
    }
  }
});
