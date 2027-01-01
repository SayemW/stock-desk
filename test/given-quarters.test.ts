// The fourth quarters from the releases that are kept, put into the stored figures: what the build does each evening.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "given-quarters-"));
const { db } = await import("../src/server/db.ts");
const { READER } = await import("../src/server/adjusted.ts");
const { olderFigures, storedCompany } = await import("../src/server/companies.ts");
const { givenBy, putGivenQuarters } = await import("../src/server/given-quarters.ts");
const { keepingStatements } = await import("../src/server/release-statements.ts");
const { readTables } = await import("../src/shared/html-tables.ts");
const { shortFigures } = await import("../src/shared/older-figures.ts");
const { pageOf } = await import("../src/shared/release-year.ts");
type Kept = import("../src/server/adjusted.ts").Kept;
type Table = import("../src/shared/html-tables.ts").Table;
type Period = import("../src/shared/types.ts").Period;
type Split = import("../src/shared/types.ts").Split;

const period = (end: string, eps: number, epsDerived = false): Period =>
  ({ start: "", end, eps, epsChange: null, epsDerived, sales: null, salesChange: null, salesDerived: false, announced: null });
/** A results release with a quarter and a year beside it, each with the year before. */
const page = (quarter: [string, string], year: [string, string]) => `<p>Statements of income</p><table>
  <tr><td></td><td colspan="2">Three months ended December 31,</td><td colspan="2">Twelve months ended December 31,</td></tr>
  <tr><td></td><td>2025</td><td>2024</td><td>2025</td><td>2024</td></tr>
  <tr><td>Revenue</td><td>500</td><td>400</td><td>1,900</td><td>1,500</td></tr>
  <tr><td>Net income</td><td>100</td><td>90</td><td>400</td><td>300</td></tr>
  <tr><td>Diluted net income per share &amp; unit</td><td>${quarter[0]}</td><td>${quarter[1]}</td><td>${year[0]}</td><td>${year[1]}</td></tr></table>`;
const release = (...of: Parameters<typeof page>) => readTables(page(...of));
const FOLDER = "https://www.sec.gov/Archives/edgar/data/1/000000000126000001";
const said = (now: number | null, before: number | null, filed = "2026-02-05") =>
  ({ "x 3": { end: "2025-12-31", filing: `${FOLDER}/0000000001-26-000001-index.htm`, official: { now, before }, pair: { now: null, before: null }, how: "", filed, checked: false } }) as Kept["said"];
const company = { quarters: [period("2024-12-31", 25.8441, true), period("2025-09-30", 3.74), period("2025-12-31", 3.4868, true)], years: [period("2024-12-31", 32.6), period("2025-12-31", 12.86)] };
const given = (of: [number, number], table: Table[], splits: Split[] = []) => givenBy(said(...of), company, splits, () => table).map((g) => [g.end, g.eps, g.year]);

test("beside each fourth quarter stands the year of the same release", () => {
  // Monolithic Power put both years right after its release.
  assert.deepEqual(given([3.46, 29.88], release(["$3.46", "$29.88"], ["$12.75", "$36.59"])), [["2024-12-31", 29.88, 36.59], ["2025-12-31", 3.46, 12.75]]);
  assert.deepEqual(given([3.46, 29.88], []), [["2024-12-31", 29.88, null], ["2025-12-31", 3.46, null]], "without the release's tables there's none");
});

test("after a split the year is put on the same shares as the quarter", () => {
  assert.deepEqual(given([1.73, 14.94], release(["$3.46", "$29.88"], ["$25.72", "$65.20"]), [{ date: "2026-06-01", ratio: 2 }]), [["2024-12-31", 14.94, 32.6], ["2025-12-31", 1.73, 12.86]]);
});

test("tables kept without their empty cells are the same again as a page", () => {
  const kept = release(["$3.46", "$29.88"], ["$12.75", "$36.59"]).map((t) => ({ ...t, rows: t.rows.map((r) => r.filter((c) => c.text)) }));
  assert.deepEqual(readTables(pageOf(kept)).map((t) => t.rows.map((r) => r.filter((c) => c.text))), kept.map((t) => t.rows));
});

test("where the tables have two figures for a year, as before and after it was put right, ours counts", () => {
  const [one] = release(["$3.46", "$29.88"], ["$12.75", "$36.59"]), [other] = release(["$3.46", "$29.88"], ["$12.86", "$32.60"]);
  assert.deepEqual(given([3.46, 29.88], [one!, other!]).map((g) => g[2]), [32.6, 12.86]);
});

test("the year is only taken from the row that the quarter is in", () => {
  // Class B's quarter beside class A's year, which is the one that was filed.
  const [a] = release(["$0.33", "$0.31"], ["$1.60", "$1.50"]), [b] = release(["$0.30", "$0.28"], ["$1.45", "$1.35"]);
  const both = [{ ...a!, rows: [...a!.rows, b!.rows.at(-1)!] }], years = { quarters: [period("2025-12-31", 0.35, true)], years: [period("2025-12-31", 1.6)] };
  assert.deepEqual([0.3, 0.33, 0.29].map((eps) => givenBy(said(eps, null), years, [], () => both).map((g) => g.year)), [[1.45], [1.6], [null]]);
});

const NOTHING = { end: null, now: null, then: null };
/** A company as the build has it stored, with one release read and its tables kept. */
async function store(symbol: string, official: [number, number], html: string) {
  const quarters = ["2025-03-31", "2025-06-30", "2025-09-30"].map((end) => period(end, 1)), sum = { end: "2025-12-31", now: 3.9512, then: 2, years: 3 };
  const figures = { symbol, sic: "", industry: "", quarters: [...quarters, period("2025-12-31", 0.9512, true)], years: [period("2025-12-31", 4)], shares: null, annual: {}, trailing: { eps: sum, sales: null } };
  const older = shortFigures({ quarters: [period("2024-12-31", 0.8, true)], years: [period("2024-12-31", 3)] });
  db.prepare("INSERT OR REPLACE INTO companies (symbol, outcome, filed, data, checked_at, older) VALUES (?, 'ok', '20 a 2026-02-05 []', ?, 1, ?)").run(symbol, JSON.stringify(figures), JSON.stringify(older));
  const kept = { asOf: "2026-02-06", splits: [], said: said(...official), rows: [], none: "", growth: { quarters: NOTHING, year: NOTHING, filings: [], how: "" }, older: [], years: [] };
  db.prepare("INSERT OR REPLACE INTO adjusted VALUES (?, ?, 'x', ?, 1)").run(symbol, READER, JSON.stringify(kept));
  await keepingStatements(async () => html, () => new Date("2026-02-06"))(`${FOLDER}/release.htm`);
}
const build = () => { const lines: string[] = []; putGivenQuarters((line) => lines.push(line)); return lines.join("\n"); };
const row = (symbol: string) => JSON.stringify(db.prepare("SELECT data, older FROM companies WHERE symbol = ?").get(symbol));

test("where the adjusted figure is from the text, the official one beside it is ours and not the release's", () => {
  const tables = () => release(["$3.49", "$25.84"], ["$12.86", "$32.60"]), of = (how: string) => { const all = said(3.4868, 25.8441); all["x 3"]!.how = how; return givenBy(all, company, [], tables).length; };
  assert.deepEqual(["In the text: adjusted EPS", "One side only: In the text: by its headings: Adjusted EPS", "Adjusted EPS", "not sure: it speaks of adjusted EPS but no row was found"].map(of), [0, 0, 2, 2]);
});

test("the build puts them into the stored figures, the older ones too, and a second evening changes nothing", async () => {
  await store("AAA", [0.98, 0.82], page(["$0.98", "$0.82"], ["$4.00", "$3.00"]));
  assert.match(build(), /: 2, 2 of them another figure than the one worked out \(AAA 2024-12-31 0\.8 > 0\.82; AAA 2025-12-31 0\.9512 > 0\.98\)/);
  const { quarters, trailing } = storedCompany("AAA")!, last = quarters.at(-1)!;
  assert.deepEqual([quarters.length, last.eps, last.epsDerived, last.epsGiven, last.epsChange?.toFixed(1)], [4, 0.98, false, true, "19.5"]);
  assert.deepEqual([trailing!.eps!.now, trailing!.eps!.then, trailing!.sales], [4, 2, null]);
  assert.deepEqual([olderFigures("AAA")!.quarters.eps, olderFigures("AAA")!.quarters.marks, olderFigures("AAA")!.years.eps], [[0.82], [0], [3]]);
  const before = row("AAA");
  assert.match(build(), /: 0, 0 of them/);
  assert.equal(row("AAA"), before);
});

test("a company whose release has another year stays as it was", async () => {
  await store("BBB", [0.98, 0.82], page(["$0.98", "$0.82"], ["$4.20", "$3.30"]));
  const before = row("BBB");
  build();
  assert.equal(row("BBB"), before);
});

test("after an error everything is as it was, and the build goes on", async () => {
  await store("CCC", [0.98, 0.82], page(["$0.98", "$0.82"], ["$4.00", "$3.00"]));
  db.prepare("INSERT OR REPLACE INTO companies (symbol, outcome, filed, data, checked_at) VALUES ('DDD', 'ok', '20 a 2026-02-05 []', 'you@example.com', 1)").run();
  db.prepare("INSERT INTO adjusted SELECT 'DDD', reader, latest, data, 1 FROM adjusted WHERE symbol = 'CCC'").run();
  const before = row("CCC"), said = build();
  assert.match(said, /stopped on an error/);
  assert.doesNotMatch(said, /@/);
  assert.equal(row("CCC"), before);
});
