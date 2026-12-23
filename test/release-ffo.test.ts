import assert from "node:assert/strict";
import { test } from "node:test";
import { readTables } from "../src/shared/html-tables.ts";
import { commonKind, ffoIn, ffoKind } from "../src/shared/release-ffo.ts";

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

test("a company goes by the first kind that all its quarters have with the year before", () => {
  const one = (before: number | null) => ({ now: 1, before, label: "" });
  assert.equal(commonKind([{ core: one(1), plain: one(1) }, { plain: one(2) }]), "plain");
  assert.equal(commonKind([{ core: one(1), affo: one(1) }, { core: one(null), affo: one(1) }]), "affo");
  assert.equal(commonKind([{ core: one(1) }, {}]), null);
  assert.equal(commonKind([]), null);
});
