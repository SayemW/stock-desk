import assert from "node:assert/strict";
import test from "node:test";
import { tableCsv } from "../src/web/table.ts";

test("CSV preserves row order, precision, zero and empty fields", () => {
  const header = tableCsv([]);
  assert.match(header, /^Symbol,Company,Combined,RS 12M,EPS rating,Group,Price,Change \(%\),/);
  const csv = tableCsv([
    { symbol: "Z", name: 'A, "B"\nC', price: 0.12345, change: -2, offHigh: 0, yearChange: null, combined: 91, industry: null },
    { symbol: "A", loadFailed: true },
  ]);
  assert.equal(csv, header + '"Z","A, ""B""\nC",91,,,,0.12345,-2,,0,,,\r\n"A",,,,,,,,,,,,\r\n');
});

test("spreadsheet formula prefixes in company names are escaped", () => {
  for (const name of ["=1", " +2", "\t-3", "@test"]) {
    assert.ok(tableCsv([{ symbol: "A", name }]).includes(`"'${name}"`));
  }
});
