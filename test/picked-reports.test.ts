import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Measured, Ranks } from "../src/server/measures.ts";
import { expectedResults, isComing } from "../src/shared/results.ts";
import { resultsExpected, topRated } from "../src/shared/stocks.ts";
import type { Period } from "../src/shared/types.ts";
import { withColumn } from "../src/web/columns.ts";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "desk-picked-"));
const { stocksOf } = await import("../src/server/measures.ts");
const { pastReport, report } = await import("../src/server/reports.ts");

const ENDS = ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const quarters = (...announced: (string | null)[]) => announced.map((day, i) => ({ end: ENDS[i], announced: day }) as Period);
const YEAR = ["2026-01-28", "2026-04-29", "2026-07-29", "2026-10-28"];
const latest = (day: string) => ({ day, filed: true });

test("the next results are expected 52 weeks after the same quarter's, on the same weekday", () => {
  assert.equal(expectedResults(quarters(...YEAR), latest("2026-10-28"), "2026-12-22"), "2027-01-27");
  assert.equal(new Date("2027-01-27").getUTCDay(), new Date("2026-01-28").getUTCDay());
});

test("a company that has announced the quarter isn't expected again, and a late one is waited for a week", () => {
  // It came five days early: next is the April quarter, whose day is too far off to say.
  assert.equal(expectedResults(quarters(...YEAR), latest("2027-01-22"), "2027-01-23"), "2027-04-28");
  assert.equal(expectedResults(quarters(...YEAR), latest("2026-10-28"), "2027-02-03"), "2027-01-27");
  assert.equal(expectedResults(quarters(...YEAR), latest("2026-10-28"), "2027-02-04"), null);
});

test("nothing is expected where last year's day isn't known, rather than the quarter after it", () => {
  assert.equal(expectedResults(quarters(null, ...YEAR.slice(1)), latest("2026-10-28"), "2026-12-22"), null);
  assert.equal(expectedResults([], null, "2026-12-22"), null);
});

test("first estimates and deliveries, days after a quarter's end, aren't results", () => {
  assert.equal(expectedResults(quarters("2026-01-02", "2026-04-02", "2026-07-02", "2026-10-02"), latest("2026-10-02"), "2026-12-22"), null);
  assert.equal(expectedResults(quarters("2026-01-05", ...YEAR.slice(1)), latest("2026-10-28"), "2026-12-22"), null);
  // Out 17 days after a quarter that SEC's data doesn't have yet: these are its results.
  const november = ["2025-11-30", "2026-02-28", "2026-05-31", "2026-08-31"].map((end, i) => ({ end, announced: ["2025-12-18", "2026-03-19", "2026-06-23", "2026-09-22"][i] }) as Period);
  assert.equal(expectedResults(november, latest("2026-12-17"), "2026-12-21"), "2027-03-18");
  assert.equal(expectedResults(november, latest("2026-09-22"), "2026-12-15"), "2026-12-17");
  // An estimate this January doesn't stand for the results that follow it.
  assert.equal(expectedResults(quarters(...YEAR), latest("2027-01-05"), "2027-01-15"), "2027-01-27");
});

test("a company whose quarters have moved isn't expected on last year's days", () => {
  const ends = ["2025-08-31", "2025-11-30", "2026-02-28", "2026-05-31", "2026-09-30"], days = ["2025-09-18", "2025-12-18", "2026-03-19", "2026-06-23", "2026-10-28"];
  const moved = ends.map((end, i) => ({ end, announced: days[i] }) as Period);
  assert.equal(expectedResults(moved, latest("2026-10-28"), "2026-12-22"), null);
});

test("a quarter in the list without figures, with only an estimate out, is still to come", () => {
  const list = [...quarters(...YEAR), { end: "2026-12-31", announced: "2027-01-05" } as Period];
  assert.equal(expectedResults(list, { day: "2027-01-05", filed: false }, "2027-01-15"), "2027-01-27");
});

test("two weeks ahead is coming", () => {
  assert.deepEqual(["2026-12-20", "2027-01-05", "2027-01-06"].map((day) => isComing(day, "2026-12-22")), [true, true, false]);
});

const stock = (symbol: string, values: object) => [symbol, {
  symbol, name: symbol, earned: null, unsteady: null, series: { time: ["2026-12-21"], close: [50] },
  values: { price: 50, avgVolume: 200_000, ...values },
}] as const;
const measured = (...stocks: ReturnType<typeof stock>[]) => ({ stocks: new Map(stocks), snapshot: { asOf: "2026-12-21", updated: null }, marketMultiple: null }) as unknown as Measured;

test("expected results come soonest first, then the largest company, without thin or cheap stocks", () => {
  const found = resultsExpected(stocksOf({ grades: null, prices: null }, measured(
    stock("LATER", { expected: "2026-12-30", marketValue: 9e9 }), stock("SMALL", { expected: "2026-12-23", marketValue: 1e9 }),
    stock("LARGE", { expected: "2026-12-23", marketValue: 5e9 }), stock("FAR", { expected: "2027-01-27" }), stock("NONE", { expected: null }),
    stock("CHEAP", { expected: "2026-12-23", price: 5 }), stock("THIN", { expected: "2026-12-23", avgVolume: 5000 }))));
  assert.deepEqual(found.rows.map((r) => r.symbol), ["LARGE", "SMALL", "LATER"]);
  assert.equal(found.covered, 7);
});

const ratings: Record<string, [combined: number, strength: number, earnings: number]> = { BEST: [99, 90, 95], TIED: [97, 80, 80], STRONGER: [97, 98, 85], WEAK: [97, 79, 99], POOR: [97, 99, 79], LOW: [94, 99, 99] };
const by = <T,>(of: (r: [number, number, number]) => T) => Object.fromEntries(Object.entries(ratings).map(([symbol, r]) => [symbol, of(r)]));
const ranks = {
  grades: { strength: { combined: by((r) => r[0]), industry: {} }, ranks: by((r) => ({ earnings: r[2], business: null })) },
  prices: { ratings: by((r) => ({ months12: r[1] })) },
} as unknown as Ranks;

test("top ratings need the combined one and both parts, the best first", () => {
  const found = topRated(stocksOf(ranks, measured(...Object.keys(ratings).map((symbol) => stock(symbol, {})), stock("UNRATED", {}))));
  assert.deepEqual(found.rows.map((r) => r.symbol), ["BEST", "STRONGER", "TIED"]);
});

test("top ratings aren't complete before the ratings are there, and a past day has none", () => {
  const status = { expected: 1, loaded: 1, failed: 0, noData: 0, running: false, complete: true };
  assert.equal(report("top-rated", status, true, { grades: null, prices: null }).complete, false);
  assert.equal(report("top-rated", status, true, ranks).complete, true);
  assert.equal(report("expected", status, true, ranks).column, "expected");
  assert.throws(() => pastReport("top-rated", () => { throw new Error("not asked"); }, { measured: measured(), ranks }), /past days/);
});

test("a report's own column stands after the name, once, and leaves the chosen ones as they are", () => {
  const view = { visible: ["symbol", "name", "price", "change"], locked: ["symbol"] };
  assert.deepEqual(withColumn(view, "expected").visible, ["symbol", "name", "expected", "price", "change"]);
  assert.deepEqual(withColumn({ visible: ["symbol", "price", "name"], locked: ["symbol", "price"] }, "expected").visible, ["symbol", "price", "name", "expected"]);
  assert.equal(withColumn(view), view);
  assert.equal(withColumn(view, "price"), view);
  assert.equal(view.visible.length, 4);
});
