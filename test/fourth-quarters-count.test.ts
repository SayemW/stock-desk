import assert from "node:assert/strict";
import { test } from "node:test";
import { linesOf, pageOf } from "../scripts/fourth-quarters-count.ts";
import type { Kept } from "../src/server/adjusted.ts";
import { readTables, type Table } from "../src/shared/html-tables.ts";
import type { Period } from "../src/shared/types.ts";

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
const lines = (given: [number, number], table: Table[]) => linesOf(company, said(...given), () => table).map((l) => [l.end, l.from, l.given, l.filedYear, l.year]);

test("beside each fourth quarter stands the year of the same release, and the one that was filed", () => {
  // Monolithic Power put both years right after its release.
  assert.deepEqual(lines([3.46, 29.88], release(["$3.46", "$29.88"], ["$12.75", "$36.59"])), [["2024-12-31", "later", 29.88, 32.6, 36.59], ["2025-12-31", "own", 3.46, 12.86, 12.75]]);
});

test("after a split the year is put on the same shares as the quarter", () => {
  assert.deepEqual(lines([1.73, 14.94], release(["$3.46", "$29.88"], ["$25.72", "$65.20"])), [["2024-12-31", "later", 14.94, 32.6, 32.6], ["2025-12-31", "own", 1.73, 12.86, 12.86]]);
});

test("without the release's tables there's no year", () => {
  assert.deepEqual(lines([3.46, 29.88], []).map((l) => l[4]), [null, null]);
});

test("tables kept without their empty cells are the same again as a page", () => {
  const kept = release(["$3.46", "$29.88"], ["$12.75", "$36.59"]).map((t) => ({ ...t, rows: t.rows.map((r) => r.filter((c) => c.text)) }));
  assert.deepEqual(readTables(pageOf(kept)).map((t) => t.rows.map((r) => r.filter((c) => c.text))), kept.map((t) => t.rows));
});
