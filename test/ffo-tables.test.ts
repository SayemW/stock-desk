import assert from "node:assert/strict";
import { test } from "node:test";
import { byQuarter, checkedLines, ffoTables, inText, type Told } from "../scripts/ffo-tables.ts";
import { ffoIn } from "../src/shared/release-ffo.ts";
import { fullTables } from "../src/shared/release-statement.ts";

const row = (...cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const table = (...rows: string[]) => `<table>${rows.join("")}</table>`;

test("of a trust's release the tables with FFO are kept, without its sentences and anybody's name or number", () => {
  const note = `(1) We define Core FFO as FFO without ${"items that we think say little of how our buildings do, ".repeat(4)}as others may not.`;
  const html = `<p>Our homes did well, said Jane Roe, who runs them. Results for the three months ended September 30, 2026 and 2025 (in thousands, except per share data)</p>
    ${table(row("", "2026", "2025"), row("Revenues", "100", "90"), row("Core FFO per diluted share", "$1.10", "$1.02"), row("Jane Roe, jane@example.com", "1", "2"), row("2 loans @ 5%", "1", "2"), row(note))}
    ${table(row("", "2026", "2025"), row("Revenues", "100", "90"), row("Net income", "10", "9"))}`;
  const tables = ffoTables(html);
  assert.equal(tables.length, 1);
  assert.doesNotMatch(JSON.stringify(tables), /@|Jane|homes|define/);
  assert.equal(tables[0]!.before, "three months ended September 30, 2026 and 2025 (in thousands, except per share data");
  // What is left is enough to read it.
  assert.deepEqual(ffoIn(fullTables(tables), "2026-09-30").core, { now: 1.1, before: 1.02, label: "Core FFO per diluted share" });
});

test("of a text without tables only figures are kept, also where the earnings don't tell which is of when", () => {
  const html = `<p>Net earnings per diluted share was $0.63 for the quarter, unchanged. Core funds from operations (Core FFO)* per diluted share was $1.42 for the quarter, compared with $1.28 for the same period in 2024. Call Jane Roe.</p>
    <p>Net earnings per share - Diluted $ 0.63 $ 0.63 Core FFO per share - Diluted $ 1.42 $ 1.28 Total</p>`;
  assert.deepEqual(inText(html, { now: 0.63, before: 0.63 }), { pairs: {}, near: [["core", [1.42]], ["core", [1.42, 1.28]]] });
  assert.equal(inText("<p>We build homes. Sales were $1.10 a share.</p>", { now: 1, before: 2 }), undefined);
});

test("a quarter has all its results filings, and others only where there are none", () => {
  const ends = ["2026-03-31", "2026-06-30"], first = { accn: "1", filed: "2026-04-28" }, mended = { accn: "2", filed: "2026-05-04" };
  const beside = { accn: "3", filed: "2026-05-05", perhaps: true }, report = { accn: "4", filed: "2026-07-30", perhaps: true };
  assert.deepEqual(byQuarter([report, beside, mended, first], ends), [["2026-06-30", [report]], ["2026-03-31", [mended, first]]]);
});

test("with an address in it nothing is written, and the error doesn't say which", () => {
  const told = (before: string): Told => ({ symbol: "AAA", end: "2026-09-30", url: "https://www.sec.gov/x.htm", tables: [{ before, rows: [] }] });
  assert.equal(checkedLines([told("FFO")], "somebody").split("\n").length, 2);
  for (const words of ["x@example.com", "x%40example.com", "ask somebody"]) assert.throws(() => checkedLines([told(words)], "somebody"), { message: "There is an address in it, so nothing is written" });
});
