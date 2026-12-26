import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DuckDBConnection } from "@duckdb/node-api";
import { archives, read } from "../scripts/statement-lines.ts";

test("the archives on SEC's page, the newest first", () => {
  const page = `<a href="/files/dera/data/financial-statement-data-sets/2025q4.zip">2025 Q4</a> <a href="/files/financial-statement-data-sets/2026q3.zip">2026 Q3</a> <a href="/files/other/2026q3_nport.zip">x</a>`;
  assert.deepEqual(archives(page).map((a) => a.quarter), ["2026q3", "2025q4"]);
  assert.equal(archives(page)[0]!.path, "/files/financial-statement-data-sets/2026q3.zip");
});

/** As SEC writes them: what has a quote or a tab in it is quoted. */
const table = (...rows: string[][]) => rows.map((row) => row.map((v) => (/["\t]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)).join("\t")).join("\n") + "\n";

test("a report's income statement comes line by line, with the values of its own period for the whole company", async () => {
  const dir = mkdtempSync(join(tmpdir(), "statements-"));
  try {
    writeFileSync(join(dir, "sub.txt"), table(["adsh", "cik", "name", "sic", "countryba", "form", "period", "fy", "fp", "filed", "prevrpt"],
      ["a", "1", "ONE \"1\" CO", "3990", "US", "10-K", "20251231", "2025", "FY", "20260220", "0"], ["b", "1", "ONE CO", "3990", "US", "8-K", "20251231", "2025", "FY", "20260220", "0"],
      ["c", "2", "TWO CO", "3990", "US", "10-Q", "20260331", "2026", "Q1", "20260501", "1"]));
    const num = (tag: string, ddate: string, qtrs: string, segments: string, value: string) => ["a", tag, "us-gaap/2025", ddate, qtrs, "USD", segments, "", value, ""];
    writeFileSync(join(dir, "num.txt"), table(["adsh", "tag", "version", "ddate", "qtrs", "uom", "segments", "coreg", "value", "footnote"],
      num("Revenues", "20251231", "4", "", "100"), num("Revenues", "20241231", "4", "", "90"), num("Revenues", "20251231", "1", "", "30"), num("Revenues", "20251231", "4", "ProductOrService=Goods;", "60"),
      ["a", "Revenues", "us-gaap/2025", "20251231", "4", "USD", "", "Daughter", "7", "A note\twith a tab"], num("EarningsPerShareDiluted", "20251231", "4", "ClassOfStock=CommonClassA;", "1.5")));
    const pre = (line: string, stmt: string, tag: string, plabel: string, inpth = "0") => ["a", "4", line, stmt, inpth, "H", tag, "us-gaap/2025", plabel, "0"];
    writeFileSync(join(dir, "pre.txt"), table(["adsh", "report", "line", "stmt", "inpth", "rfile", "tag", "version", "plabel", "negating"],
      pre("10", "IS", "EarningsPerShareDiluted", "Diluted"), pre("2", "IS", "Revenues", "Total \"net\" revenue"), pre("3", "BS", "Assets", "Assets"), pre("4", "IS", "Revenues", "In brackets", "1")));
    execFileSync("zip", ["-q", "-j", join(dir, "2026q1.zip"), ...["sub", "num", "pre"].map((t) => join(dir, `${t}.txt`))]);
    assert.deepEqual(await read(dir), { reports: 1, lines: 2, sales: 1, classes: 1 });
    const conn = await DuckDBConnection.create();
    const rows = (await conn.runAndReadAll(`SELECT line, tag, plabel, value FROM read_parquet('${join(dir, "lines.parquet")}')`)).getRows();
    conn.closeSync();
    assert.deepEqual(rows, [[2, "Revenues", 'Total "net" revenue', 100], [10, "EarningsPerShareDiluted", "Diluted", null]]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
