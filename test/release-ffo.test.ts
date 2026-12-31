import assert from "node:assert/strict";
import { test } from "node:test";
import { readTables } from "../src/shared/html-tables.ts";
import { commonKind, ffoIn, ffoInText, ffoKind } from "../src/shared/release-ffo.ts";

const cells = (row: string) => `<tr>${row.split("|").map((c) => { const [, span, text] = /^(?:(\d):)?(.*)$/.exec(c)!; return `<td colspan="${span ?? 1}">${text}</td>`; }).join("")}</tr>`;
const HEADS = ["|2:Three Months Ended September 30,|2:Nine Months Ended September 30,", "|2026|2025|2026|2025"];
const read = (rows: string[], months = 3) => ffoIn(readTables(`<table>${rows.map(cells).join("")}</table>`), "2026-09-30", months);
const pairs = (found: ReturnType<typeof read>) => Object.fromEntries(Object.entries(found).map(([kind, f]) => [kind, [f.now, f.before]]));

test("each kind of FFO per share is read under its own name, the diluted one first", () => {
  const rows = [...HEADS, "Net income per share - diluted|0.20|0.10|0.60|0.50", "FFO|42,832|37,754|120,952|117,422", "Basic FFO per share|0.57|0.50|1.60|1.55", "Diluted FFO per share|0.56|0.49|1.57|1.53",
    "Core FFO per diluted share and unit|0.60|0.52|1.70|1.60", "Adjusted FFO per diluted share|0.40|0.41|1.20|1.21", "AFFO per share|0.38|0.37|1.10|1.09", "Dividends per share|0.34|0.34|1.02|1.02"];
  assert.deepEqual(pairs(read(rows)), { plain: [0.56, 0.49], core: [0.6, 0.52], adjusted: [0.4, 0.41], affo: [0.38, 0.37] });
  assert.deepEqual(pairs(read(rows, 9)).core, [1.7, 1.6]);
});

test("the line above a short name says what it is, but not of a dividend below it", () => {
  assert.deepEqual(pairs(read([...HEADS, "Core FFO per share:", "Basic|0.61|0.53|1.71|1.61", "Diluted|0.60|0.52|1.70|1.60", "Dividend per share|0.34|0.34|1.02|1.02"])), { core: [0.6, 0.52] });
});

test("where only the column says that it's per share, the sums beside it aren't read", () => {
  const rows = ["|4:Three Months Ended September 30,", "|2:2026|2:2025", "|Amount|Per Diluted Share|Amount|Per Diluted Share", "FFO|12,278|0.88|12,225|0.87"];
  assert.deepEqual(pairs(read(rows)), { plain: [0.88, 0.87] });
});

test("two values of one kind, hopes and items give nothing", () => {
  assert.deepEqual(read([...HEADS, "Core FFO per share|0.60|0.52|1.70|1.60", "Core FFO per share|0.61|0.52|1.70|1.60"]), {});
  assert.deepEqual([ffoKind("Projected FFO per share (diluted)", "", ""), ffoKind("Core FFO per share", "", "2026 Guidance Low"), ffoKind("Weighted average shares for FFO per share", "", "")], [null, null, null]);
  assert.deepEqual([ffoKind("Normalized FAD per share", "", ""), ffoKind("FFO per weighted average common share", "", ""), ffoKind("MFFO per share", "", ""), ffoKind("Core FFO / Wgt Avg Share", "", "")], ["core affo", "plain", "modified", "core"]);
});

test("a figure without its year before counts against one that has it, but a range is no figure", () => {
  const quarters = ["|Q3 2026|Q3 2025", "Core FFO per diluted share|0.52|0.48"], alone = (now: string) => ["|Q3 2026", `Core FFO per diluted share|${now}`];
  const both = (...tables: string[][]) => pairs(ffoIn(readTables(tables.map((rows) => `<table>${rows.map(cells).join("")}</table>`).join("")), "2026-09-30"));
  assert.deepEqual([both(quarters, alone("0.50")), both(quarters, alone("0.52"))], [{}, { core: [0.52, 0.48] }]);
  assert.deepEqual(both(quarters, ["|2:Q3 2026", "Core FFO per diluted share|0.54|0.56"]), { core: [0.52, 0.48] });
  assert.deepEqual(both(["|Q3 2026|Q3 2025", "Core FFO per share - basic|0.52|0.49", "Core FFO per share - diluted|0.52|0.48"]), { core: [0.52, 0.48] });
});

test("a company goes by the first kind that all its quarters have with the year before", () => {
  const one = (before: number | null) => ({ now: 1, before, label: "" });
  assert.equal(commonKind([{ core: one(1), plain: one(1) }, { plain: one(2) }]), "plain");
  assert.equal(commonKind([{ core: one(1), affo: one(1) }, { core: one(null), affo: one(1) }]), "affo");
  assert.equal(commonKind([{ core: one(1) }, {}]), null);
  assert.equal(commonKind([]), null);
});

test("\"per share\" in the corner is of all columns, but not as a part of the unit", () => {
  const table = (corner: string) => read(["|2:Three Months Ended September 30,", `${corner}|2026|2025`, "Net Income|1.69|2.62", "Core FFO|4.34|4.31"]);
  assert.deepEqual(pairs(table("Metric (per share)")), { core: [4.34, 4.31] });
  assert.deepEqual(table("(in thousands, except per share data)"), {});
});

test("in a text the official earnings per share show which figures are of the quarter", () => {
  const text = "Three Months Ended September 30, Nine Months Ended September 30, 2026 2025 2026 2025 Net earnings per share Diluted $ 0.86 $ 0.82 $ 3.04 $ 2.06 Core FFO per share Diluted $ 1.60 $ 1.49 $ 4.73 $ 4.37 Core FFO per share, excluding Net Promote Income Diluted $ 1.61 $ 1.50 $ 4.72 $ 4.41 Covered";
  assert.deepEqual(pairs(ffoInText(text, { now: 0.86, before: 0.82 })), { core: [1.6, 1.49], before: [1.61, 1.5] });
  assert.deepEqual(pairs(ffoInText(text, { now: 3.04, before: 2.06 })).core, [4.73, 4.37]);
  assert.deepEqual([ffoInText(text, { now: 0.5, before: 0.82 }), ffoInText(text, { now: null, before: 0.82 })], [{}, {}]);
});

test("columns headed \"30-Sep-26\" are of that day", () => {
  const rows = ["|3:Three Months Ended|Nine Months Ended", "|30-Sep-26|30-Jun-26|30-Sep-25|30-Sep-26", "Core Funds From Operations per share - diluted (2)|$2.10|$2.04|$1.89|$6.78"];
  assert.deepEqual(pairs(read(rows)), { core: [2.1, 1.89] });
});
