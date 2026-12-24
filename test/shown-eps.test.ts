import assert from "node:assert/strict";
import { test } from "node:test";
import { companyNumbers } from "../src/shared/company-numbers.ts";
import { alike, besideYearBefore, isMarked, officialOnly, officialPeriod, shownOn, withAdjusted, yearBeforeEps } from "../src/shared/shown-eps.ts";
import type { AdjustedEps, AdjustedQuarter, Company, History, Period } from "../src/shared/types.ts";
import { stripOf } from "../src/web/figures-strip.ts";
import { readTable, shortTable } from "../src/shared/files.ts";
import { officialKey } from "../src/shared/measure-types.ts";
import { growthValues } from "../src/shared/measures.ts";
import { fromTable, growthIn, values } from "../src/shared/stocks.ts";

const period = (end: string, eps: number | null, epsChange: number | null, more: Partial<Period> = {}): Period =>
  ({ start: "", end, eps, epsChange, sales: 100, salesChange: 5, epsDerived: false, salesDerived: false, announced: null, ...more });
const said = (end: string, now: number, before: number | null, filed = "2026-12-01"): AdjustedQuarter => ({ end, filed, now, before, filing: "", how: "" });
const adjusted = (quarters: AdjustedQuarter[], more: Partial<AdjustedEps> = {}): AdjustedEps => ({ quarters, older: [], years: [], growth: null, ...more });
const rounded = (x: number | null) => (x === null ? null : Math.round(x));

// What the companies' own releases say, against the official figures in SEC's data.
const RELEASES: [symbol: string, end: string, release: [number, number], change: number, official: [number, number | null]][] = [
  ["CARS", "2026-09-30", [0.58, 0.48], 21, [0.3, 150]],
  ["T", "2026-09-30", [0.65, 0.54], 20, [0.12, -90.7]],
  ["WMT", "2024-07-31", [0.67, 0.61], 10, [0.56, -42.3]],
  ["MRVL", "2026-10-31", [1.11, 0.76], 46, [0.75, -65.9]],
  ["INTC", "2026-09-26", [0.52, 0.23], 126, [0.6, -33.3]],
  ["AVGO", "2026-11-01", [3.91, 1.95], 101, [3.22, 84]],
  ["FDX", "2026-05-31", [6.31, 6.07], 4, [6.64, -2.6]],
];

test("a quarter shows what its release says, and keeps the official figures", () => {
  for (const [symbol, end, [now, before], change, [eps, epsChange]] of RELEASES) {
    const { quarters: [q] } = withAdjusted({ quarters: [period(end, eps, epsChange)], years: [] }, adjusted([said(end, now, before)]));
    assert.deepEqual([q!.eps, rounded(q!.epsChange), q!.adjusted], [now, change, { before, filed: "2026-12-01", eps, epsChange }], symbol);
    assert.ok(isMarked(q!));
  }
});

test("without a figure for the year before, both are official", () => {
  // Walmart's of July 2026 gave one side only.
  const walmart = { quarters: [period("2026-07-31", 0.8, -9.1)], years: [] };
  assert.deepEqual(withAdjusted(walmart, adjusted([said("2026-07-31", 0.81, null)])), walmart);
  // AT&T's release of a year before wasn't read here: the new one's 0.43 for it stands in.
  const att = { quarters: [period("2024-12-31", 0.56, 86.7), period("2025-12-31", 0.53, -5.4)], years: [] };
  const shown = withAdjusted(att, adjusted([said("2025-12-31", 0.52, 0.43)], { older: [said("2023-12-31", 0.54, 0.61)] })).quarters;
  assert.deepEqual(shown.map((q) => q.eps), [0.56, 0.52]);
  // The change is against the adjusted figure, not against the official one that the quarter itself shows.
  assert.equal(yearBeforeEps(shown[1]!, shown[0]), 0.43);
});

test("from an adjusted 0.00 a year before both are official, as in the rating", () => {
  const figures = { quarters: [period("2026-06-30", 0.02, 100)], years: [] };
  assert.deepEqual(withAdjusted(figures, adjusted([said("2026-06-30", 0.03, 0)])), figures);
  // Also where the 0 is what the company first gave, and the new release has another.
  assert.deepEqual(withAdjusted(figures, adjusted([said("2026-06-30", 0.03, 0.01)], { older: [said("2025-06-30", 0, 0.05)] })), figures);
});

test("the year before is what the company first gave for it, on the page as in the rating", () => {
  // PLTR's releases say nothing of the year before. AT&T gave its 2024 anew without DirecTV: 0.43 for December, first 0.54.
  for (const [end, now, before, was, first, change] of [["2026-09-30", 0.44, null, "2025-09-30", 0.21, 110], ["2025-12-31", 0.52, 0.43, "2024-12-31", 0.54, -4]] as const) {
    const eps = adjusted([said(end, now, before, "2026-11-02")], { older: [said(was, first, null, "2025-11-03")] });
    const figures = { quarters: [period(was, 0.1, null), period(end, 0.3, 200)], years: [] };
    const [own, q] = withAdjusted(figures, eps).quarters;
    assert.deepEqual([q!.eps, rounded(q!.epsChange), q!.adjusted!.before, own!.eps], [now, change, first, 0.1]);
    // A past day has the same, once the newer release was out.
    assert.deepEqual([withAdjusted(figures, eps, "2026-11-02").quarters[1], withAdjusted(figures, eps, "2026-11-01").quarters[1]!.eps], [q, 0.3]);
  }
  // A 53rd week, and a quarter that isn't a year apart.
  assert.deepEqual(besideYearBefore([said("2026-10-03", 2, 1), said("2025-09-27", 1.5, 1), said("2025-06-28", 9, 1)]).map((r) => r.before), [1.5, 1, 1]);
});

test("from a loss an adjusted change is marked as an official one is, each by its own year before", () => {
  const [q] = withAdjusted({ quarters: [period("2026-06-27", -2.16, null)], years: [] }, adjusted([said("2026-06-27", 0.42, -0.1)])).quarters;
  assert.deepEqual([q!.eps, rounded(q!.epsChange), q!.epsFromLoss, officialPeriod(q!).epsFromLoss], [0.42, 520, true, undefined]);
  const official = period("2026-06-27", 0.3, 160, { epsFromLoss: true });
  const [other] = withAdjusted({ quarters: [official], years: [] }, adjusted([said("2026-06-27", 0.42, 0.4)])).quarters;
  assert.equal(other!.epsFromLoss, undefined);
  assert.deepEqual(officialPeriod(other!), official);
});

test("on a past day only the releases of then count", () => {
  const figures = { quarters: [period("2026-06-30", 0.25, 127.3)], years: [] }, eps = adjusted([said("2026-06-30", 0.51, 0.41, "2026-08-06")]);
  assert.equal(withAdjusted(figures, eps, "2026-08-05").quarters[0]!.eps, 0.25);
  assert.equal(withAdjusted(figures, eps, "2026-08-06").quarters[0]!.eps, 0.51);
  // The same from a stock's file, which has the adjusted ones in it already.
  const growth = { end: "2026-09-30", now: 1.98, then: 1.5, how: "" }, later = four.map((q, i) => ({ ...q, filed: i ? q.filed : "2026-12-05" }));
  for (const day of ["2026-12-04", "2026-12-05"]) assert.deepEqual(shownOn(withAdjusted(cars, adjusted(later, { growth })), day), withAdjusted(cars, adjusted(later, { growth }), day), day);
  // The growth counts from its release on, also where that gave the quarter without the one a year before.
  const alone = adjusted(later.map((q, i) => (i ? q : { ...q, before: null })), { growth });
  for (const [day, now] of [["2026-12-04", 0.75], ["2026-12-05", 1.98]] as const) {
    const onDay = shownOn(withAdjusted(cars, alone), day);
    assert.equal(onDay.trailing!.eps!.now, now);
    assert.deepEqual(onDay, withAdjusted(cars, alone, day), day);
  }
});

const ENDS = ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const NO_ANNUAL = { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null };
const cars: Company = {
  symbol: "CARS", sic: "", industry: "", shares: 60, annual: NO_ANNUAL,
  quarters: ENDS.map((end, i) => period(end, [0.12, 0.08, 0.25, 0.3][i]!, [-53.8, null, 127.3, 150][i]!)),
  years: [period("2024-12-31", 0.72, -58.6), period("2025-12-31", 0.32, -55.6)],
  trailing: { eps: { end: "2026-09-30", now: 0.75, then: 0.5, years: 3 }, sales: null },
};
const four = ENDS.map((end, i) => said(end, [0.44, 0.45, 0.51, 0.58][i]!, [0.49, 0.37, 0.41, 0.48][i]!)).reverse();
const history: History = { symbol: "CARS", bars: [{ time: "2026-12-21", open: 19.8, high: 19.8, low: 19.8, close: 19.8, volume: 1 }], splits: [], firstTradeDate: null, fetchedAt: "" };
const numbers = (company: Company) => companyNumbers(company, history, [], false, Date.parse("2026-12-22"));

test("four quarters are added up only where all are of one kind", () => {
  const all = withAdjusted(cars, adjusted(four)), three = withAdjusted(cars, adjusted(four.slice(0, 3)));
  assert.deepEqual([numbers(all).priceEarnings, numbers(all).official!.priceEarnings].map((x) => x!.toFixed(1)), ["10.0", "26.4"]);
  assert.deepEqual([numbers(three).priceEarnings, numbers(three).official], [numbers(cars).priceEarnings, undefined]);
  assert.deepEqual(alike(three.quarters).map((q) => q.eps), cars.quarters.map((q) => q.eps));
});

test("years, and the growth over three, go the same way", () => {
  const growth = { end: "2026-09-30", now: 1.98, then: 1.5, how: "" };
  const shown = withAdjusted(cars, adjusted(four, { years: [said("2025-12-31", 1.75, 1.71)], growth }));
  // By the official ones the year fell; against 2024's own 0.72 it would seem to have doubled.
  assert.deepEqual([numbers(shown).yearsUp, numbers(shown).official!.yearsUp], [{ up: 1, of: 1 }, { up: 0, of: 1 }]);
  assert.deepEqual([shown.trailing!.eps!.now, shown.trailing!.eps!.official], [1.98, cars.trailing!.eps]);
  // Of an older quarter than the latest, the growth isn't taken.
  assert.equal(withAdjusted(cars, adjusted(four, { growth: { ...growth, end: "2026-06-30" } })).trailing!.eps, cars.trailing!.eps);
});

test("the official figures come back as they were", () => {
  const estimated = { ...cars, quarters: cars.quarters.map((q) => ({ ...q, epsEstimated: true as const })) };
  const growth = { end: "2026-09-30", now: 1.98, then: 1.5, how: "" };
  for (const company of [cars, estimated]) {
    assert.deepEqual(officialOnly(withAdjusted(company, adjusted(four, { years: [said("2025-12-31", 1.71, 1.71)], growth }))), company);
    assert.deepEqual(officialOnly(company), company);
  }
});

test("the measures of the table and the screens follow", () => {
  const { quarters, years } = withAdjusted(cars, adjusted(four)), values = growthValues(quarters, years, Date.parse("2026-12-22"));
  assert.deepEqual([0, 1, 2, 3].map((i) => rounded(values[`epsChange${i}`] as number)), [21, 24, 22, -10]);
  assert.equal(values.epsSpeeding, false);
});

test("the strip marks adjusted earnings, and has the official ones for the pointer", () => {
  const before = period("2025-09-30", 0.12, -57.1), { quarters } = withAdjusted({ ...cars, quarters: [before, ...cars.quarters] }, adjusted(four));
  const { boxes } = stripOf(quarters, [before.end, ...ENDS], "Quarter"), last = boxes.at(-1)!;
  const said = ({ now, then, percent }: (typeof last.cells)[number]) => [now, then, percent];
  assert.deepEqual(said(last.cells[0]!), ["adj. 0.58", "vs 0.48", "+20.8%"]);
  assert.deepEqual(said(last.official![0]!), ["official 0.30", "vs 0.12", "+150%"]);
  // Where only the change has room, the mark stands before it.
  assert.equal(last.official![0]!.mark, "official ");
  assert.deepEqual([boxes[0]!.cells[0]!.mark, boxes[0]!.official], ["", undefined]);
});

test("a ready-made table tells adjusted values from official ones, also where there is no official one", () => {
  const official = officialKey("epsChange0"), columns = { epsChange0: [20.8333, 7, 126.1], [official]: [150, 7, null] };
  const stocks = fromTable(readTable(shortTable({ asOf: "2026-12-21", updated: "", symbols: ["CARS", "KO", "INTC"], names: ["", "", ""], columns })));
  const { rows } = values(stocks, { symbols: ["CARS", "KO", "INTC"], ids: ["epsChange0"] });
  assert.deepEqual(rows.map((r) => r.values), [{ epsChange0: 20.83, [official]: 150 }, { epsChange0: 7 }, { epsChange0: 126.1, [official]: null }]);
  assert.deepEqual([0, 1].map((i) => growthIn((key) => stocks.value(i, key)).epsOfficial), [150, undefined]);
});
