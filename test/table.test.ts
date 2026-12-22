import { layout, choices } from "../src/web/columns.ts";
import { parseKey } from "../src/shared/measures.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { percentText, tableCsv } from "../src/web/table.ts";

test("CSV preserves row order, precision, zero and empty fields", () => {
  const header = tableCsv([]);
  assert.match(header, /^Symbol,Company,Combined,RS 12M,EPS rating,Group,Price,Change \(%\),/);
  const csv = tableCsv([
    { symbol: "Z", name: 'A, "B"\nC', price: 0.12345, change: -2, offHigh: 0, yearChange: null, combined: 91, industry: null },
    { symbol: "A", loadFailed: true },
  ]);
  assert.equal(csv, header + '"Z","A, ""B""\nC",91,,,,0.12345,-2,,,,0,,,\r\n"A",,,,,,,,,,,,,,\r\n');
});

test("spreadsheet formula prefixes in company names are escaped", () => {
  for (const name of ["=1", " +2", "\t-3", "@test"]) {
    assert.ok(tableCsv([{ symbol: "A", name }]).includes(`"'${name}"`));
  }
});


test("saved columns tolerate invalid storage and removed measures", () => {
  assert.deepEqual(layout("{"), layout(null));
  assert.deepEqual(layout(JSON.stringify({ visible: ["symbol", "removed", "price", "price"], locked: ["removed", "price"] })),
    { visible: ["symbol", "price"], locked: ["price"] });
  for (const id of choices.keys()) assert.ok(parseKey(id), id);
});

test("CSV uses visible measures in the chosen order", () => {
  assert.equal(tableCsv([{ symbol: "X", values: { marketValue: 12000000, description: "=1" } }],
    ["symbol", "description", "marketValue"]), 'Symbol,Business,Mkt value\r\n"X","\'=1",12000000\r\n');
});

test("only changes carry a plus sign", () => {
  assert.equal(percentText("change", 2.18), "+2.2%");
  assert.equal(percentText("range", 2.18), "2.2%");
  assert.equal(percentText("netMargin", -5), "-5.0%");
});
