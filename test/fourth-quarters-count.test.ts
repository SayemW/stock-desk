import assert from "node:assert/strict";
import { test } from "node:test";
import { linesOf, pageOf, summary } from "../scripts/fourth-quarters-count.ts";
import type { Kept } from "../src/server/adjusted.ts";
import { readTables, type Table } from "../src/shared/html-tables.ts";
import type { Period, Split } from "../src/shared/types.ts";

const period = (end: string, eps: number, epsDerived = false): Period =>
  ({ start: "", end, eps, epsChange: null, epsDerived, sales: null, salesChange: null, salesDerived: false, announced: null });
/** A results release with a quarter and a year beside it, each with the year before. */
const release = (quarter: [string, string], year: [string, string]) => readTables(`<p>Statements of income</p><table>
  <tr><td></td><td colspan="2">Three months ended December 31,</td><td colspan="2">Twelve months ended December 31,</td></tr>
  <tr><td></td><td>2025</td><td>2024</td><td>2025</td><td>2024</td></tr>
  <tr><td>Diluted net income per share &amp; unit</td><td>${quarter[0]}</td><td>${quarter[1]}</td><td>${year[0]}</td><td>${year[1]}</td></tr></table>`);
const said = (now: number | null, before: number | null) =>
  ({ "x 3": { end: "2025-12-31", filing: "https://www.sec.gov/1/1-index.htm", official: { now, before }, pair: { now: null, before: null }, how: "", filed: "2026-02-05", checked: false } }) as unknown as Kept["said"];
const company = { quarters: [period("2024-12-31", 25.8441, true), period("2025-09-30", 3.74), period("2025-12-31", 3.4868, true)], years: [period("2024-12-31", 32.6), period("2025-12-31", 12.86)] };
const lines = (given: [number, number], table: Table[], splits: Split[] = []) => linesOf(company, splits, said(...given), () => table).map((l) => [l.end, l.from, l.given, l.filedYear, l.year]);

test("beside each fourth quarter stands the year of the same release, and the one that was filed", () => {
  // Monolithic Power put both years right after its release.
  assert.deepEqual(lines([3.46, 29.88], release(["$3.46", "$29.88"], ["$12.75", "$36.59"])), [["2024-12-31", "later", 29.88, 32.6, 36.59], ["2025-12-31", "own", 3.46, 12.86, 12.75]]);
});

test("after a split the year is put on the same shares as the quarter", () => {
  assert.deepEqual(lines([1.73, 14.94], release(["$3.46", "$29.88"], ["$25.72", "$65.20"]), [{ date: "2026-06-01", ratio: 2 }]), [["2024-12-31", "later", 14.94, 32.6, 32.6], ["2025-12-31", "own", 1.73, 12.86, 12.86]]);
});

test("without the release's tables there's no year", () => {
  assert.deepEqual(lines([3.46, 29.88], []).map((l) => l[4]), [null, null]);
});

test("tables kept without their empty cells are the same again as a page", () => {
  const kept = release(["$3.46", "$29.88"], ["$12.75", "$36.59"]).map((t) => ({ ...t, rows: t.rows.map((r) => r.filter((c) => c.text)) }));
  assert.deepEqual(readTables(pageOf(kept)).map((t) => t.rows.map((r) => r.filter((c) => c.text))), kept.map((t) => t.rows));
});

test("where the tables have two figures for a year, it's said that only looking for ours found it", () => {
  // As in a table of what was first reported beside what was put right.
  const [one] = release(["$3.46", "$29.88"], ["$12.75", "$36.59"]), [other] = release(["$3.46", "$29.88"], ["$12.86", "$32.60"]);
  const found = linesOf(company, [], said(3.46, 29.88), () => [one!, other!]);
  assert.deepEqual(found.map((l) => [l.year, l.blind]), [[32.6, null], [12.86, null]]);
  assert.match(summary(found), /tables kept: 2; with the year beside it: 2; the same as filed: 2, 2 of them only/);
});

test("the year is only taken from the row that the quarter is in", () => {
  // Class B's quarter beside class A's year, which is the one that was filed.
  const [a] = release(["$0.33", "$0.31"], ["$1.60", "$1.50"]), [b] = release(["$0.30", "$0.28"], ["$1.45", "$1.35"]);
  const both = [{ ...a!, rows: [...a!.rows, b!.rows.at(-1)!] }], years = { quarters: [period("2025-12-31", 0.35, true)], years: [period("2025-12-31", 1.6)] };
  assert.deepEqual([0.3, 0.33, 0.29].map((given) => linesOf(years, [], said(given, null), () => both).map((l) => [l.isInTables, l.year])), [[[true, 1.45]], [[true, 1.6]], [[false, null]]]);
});
