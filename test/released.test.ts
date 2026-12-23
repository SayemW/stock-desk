import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import type { Company, Period } from "../src/shared/types.ts";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-"));
const { db } = await import("../src/server/db.ts");
const { filedCompany, keepReleased, quarterlyGrowth, releasedQuarter, storedCompany } = await import("../src/server/companies.ts");
const { READER } = await import("../src/server/adjusted.ts");
const { takeReleased } = await import("../src/server/released.ts");
const { withReleased } = await import("../src/shared/release-quarter.ts");
const { statementsOf } = await import("../src/shared/release-statement.ts");
const { reported } = await import("../src/web/earnings-card.ts");
const { stripOf } = await import("../src/web/figures-strip.ts");

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
/** The last days of quarters, the newest first; that one is only in the release. */
const ENDS = Array.from({ length: 18 }, (_, i) => day(30 + Math.round(i * 91.25)));
const quarter = (end: string, eps: number | null, sales: number | null): Period =>
  ({ start: "", end, eps, sales, epsChange: null, salesChange: null, margin: 10, epsDerived: false, salesDerived: false, announced: null });
/** Oldest first: earnings of 1.00 and sales of 100 million in each, as SEC's data has them. */
const filed: Period[] = ENDS.slice(1).reverse().map((end) => ({ ...quarter(end, 1, 100e6), announced: new Date(Date.parse(end) + 25 * 86_400_000).toISOString().slice(0, 10) }));
const FILING = "https://www.sec.gov/Archives/edgar/data/1/000000000126000007/ex99.htm", OUT = day(5);

const words = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const row = (cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const release = (rows: string[][]) => `<p>(in thousands, except per share amounts)</p><table>${[["", `Three months ended ${words(ENDS[0]!)}`, `Three months ended ${words(ENDS[4]!)}`], ...rows].map(row).join("")}</table>`;
const ROWS = [["Net sales", "150,000", "100,000"], ["Net income", "30,000", "10,000"], ["Diluted earnings per share", "2.50", "1.00"]];

function fill(rows: string[][], quarters = filed) {
  const data = { symbol: "AAA", sic: "", industry: "", quarters, years: [], shares: 1e7, annual: {}, trailing: { eps: null, sales: null }, trailing5: { eps: null, sales: null } };
  db.exec("DELETE FROM companies; DELETE FROM adjusted; DELETE FROM release_statements");
  db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at) VALUES ('AAA', 'ok', 'x', ?, 0)").run(JSON.stringify(data));
  const none = { now: null, before: null };
  const said = { "0000000001-26-000007 3": { end: ENDS[0], pair: none, official: none, filing: FILING, how: "", filed: OUT, checked: false } };
  db.prepare("INSERT INTO adjusted VALUES ('AAA', ?, '', ?, 0)").run(READER, JSON.stringify({ asOf: OUT, splits: [], said, rows: [], none: "", growth: { quarters: {}, year: {} } }));
  db.prepare("INSERT INTO release_statements VALUES (?, ?)").run(FILING, gzipSync(JSON.stringify(statementsOf(release(rows)))));
}

test("the newest quarter comes from the release, with its changes and the growth over years", () => {
  fill(ROWS);
  assert.equal(takeReleased(), 1);
  const company = storedCompany("AAA")!, last = company.quarters.at(-1)!;
  assert.equal(company.quarters.length, filed.length + 1);
  assert.deepEqual([last.end, last.eps, last.sales, last.epsChange, last.salesChange, last.margin, last.announced, last.fromRelease], [ENDS[0], 2.5, 150e6, 150, 50, 20, OUT, true]);
  assert.deepEqual(company.trailing!.eps, { end: ENDS[0], now: 5.5, then: 4, years: 3 });
  assert.equal(company.trailing!.sales!.now, 450e6);
  assert.deepEqual(quarterlyGrowth().get("AAA"), { end: ENDS[0], epsChange: 150, salesChange: 50 });
  // What SEC has stays as it is, and on a past day before the release there's no such quarter.
  assert.equal(filedCompany("AAA")!.quarters.length, filed.length);
  assert.ok(!storedCompany("AAA", day(6))!.quarters.some((q) => q.fromRelease));
  assert.equal(storedCompany("AAA", OUT)!.quarters.at(-1)!.fromRelease, true);
});

test("the filing's figures take its place by themselves, also a few days off", () => {
  fill(ROWS);
  takeReleased();
  const released = releasedQuarter("AAA")!, end = day(32);
  const newest = (list: Period[]) => withReleased({ quarters: list }, released).quarters.at(-1)!;
  assert.equal(newest([...filed, quarter(end, 2.49, 150e6)]).eps, 2.49);
  assert.equal(newest([...filed, quarter(end, null, null)]).eps, 2.5, "the report is in, without its figures");
  assert.equal(withReleased({ quarters: [...filed, quarter(end, null, null)] }, released).quarters.length, filed.length + 1);
  // Not the next one: something between is missing.
  assert.equal(newest(filed.slice(0, -1)).fromRelease, undefined);
  keepReleased(new Map());
  assert.equal(storedCompany("AAA")!.quarters.length, filed.length);
});

test("with too few quarters before it, the growth up to the one before stays", () => {
  fill(ROWS, filed.slice(-6));
  db.exec(`UPDATE companies SET data = json_set(data, '$.trailing.eps', json('{"end":"${ENDS[1]}","now":4,"then":3,"years":3}'))`);
  takeReleased();
  assert.deepEqual(storedCompany("AAA")!.trailing!.eps, { end: ENDS[1], now: 4, then: 3, years: 3 });
});

test("without both sales and earnings there is no such quarter; without the profit only no margin", () => {
  const taken = (rows: string[][], quarters?: Period[]) => { fill(rows, quarters); return takeReleased(); };
  assert.equal(taken(ROWS.slice(0, 2)), 0, "no EPS");
  assert.equal(taken(ROWS.slice(1)), 0, "no sales");
  assert.equal(taken([["Net sales", "150,000", "101,000"], ...ROWS.slice(1)]), 0, "last year's given anew");
  assert.equal(taken(ROWS, [...filed.slice(0, -4), quarter(ENDS[4]!, null, 100e6), ...filed.slice(-3)]), 0, "nothing to check the EPS by");
  assert.equal(taken(ROWS, [...filed, quarter(ENDS[0]!, 2.5, 150e6)]), 0, "in SEC's data already");
  assert.equal(taken([ROWS[0]!, ROWS[2]!, ["Net income", "30,000", "11,000"]]), 1);
  assert.equal(storedCompany("AAA")!.quarters.at(-1)!.margin, null);
});

test("the page says quietly where the quarter is from", () => {
  fill(ROWS);
  takeReleased();
  const { quarters } = storedCompany("AAA") as Company, last = quarters.at(-1)!;
  assert.ok(reported(last, quarters).lines.some((l) => l.faint && l.text.startsWith("From the press release")));
  const [before, box] = stripOf(quarters.slice(-2), [ENDS[1]!, ENDS[0]!], "Quarter").boxes;
  assert.match(box!.headings[0]!, /, from the press release$/);
  assert.doesNotMatch(before!.headings[0]!, /press/);
});
