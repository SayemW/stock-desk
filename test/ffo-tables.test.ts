import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedLines, ffoIn, type Told } from "../scripts/ffo-tables.ts";

const row = (...cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const table = (...rows: string[]) => `<table>${rows.join("")}</table>`;

test("of a trust's release the tables and sentences with FFO are kept, and nobody's name or number", () => {
  const html = `<p>Core FFO of $1.10 per share rose from $1.02. We build homes. Call Jane Roe at (212) 555-0100 about FFO of $1.10 per share.</p>
    ${table(row("", "2026", "2025"), row("Revenues", "100", "90"), row("Net income", "10", "9"))}
    2 loans @ 5% ${table(row("", "2026", "2025"), row("Core FFO per diluted share", "$1.10", "$1.02"), row("Jane Roe, jane@example.com", "1", "2"), row("2 loans @ 5%", "1", "2"))}`;
  const { tables, lines } = ffoIn(html);
  assert.doesNotMatch(JSON.stringify(tables), /@|Jane/);
  assert.deepEqual(tables.map((t) => t.rows.map((r) => r.map(([, , text]) => text))), [[["2026", "2025"], ["Core FFO per diluted share", "$1.10", "$1.02"]]]);
  assert.deepEqual(lines, ["Core FFO of $1.10 per share rose from $1.02."]);
});

test("with an address in it nothing is written, and the error doesn't say which", () => {
  const told = (line: string): Told => ({ symbol: "AAA", end: "2026-09-30", url: "https://www.sec.gov/x.htm", tables: [], lines: [line] });
  assert.equal(checkedLines([told("FFO")], "somebody").split("\n").length, 2);
  for (const line of ["x@example.com", "x%40example.com", "ask somebody"]) assert.throws(() => checkedLines([told(line)], "somebody"), { message: "There is an address in it, so nothing is written" });
});
