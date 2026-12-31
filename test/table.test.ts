import { layout, choices } from "../src/web/columns.ts";
import { parseKey } from "../src/shared/measures.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { superseded, withQuote } from "../src/web/table-quotes.ts";
import { rowWindow } from "../src/web/table-window.ts";
import { compare, percentText, type Rated } from "../src/web/table-cells.ts";
import { tableCsv } from "../src/web/csv.ts";

test("CSV preserves row order, precision, zero and empty fields", () => {
  const header = tableCsv([]);
  assert.match(header, /^Symbol,Company,Composite,RS Rating,EPS Rating,Price,Change \(%\),/);
  const csv = tableCsv([
    { symbol: "Z", name: 'A, "B"\nC', price: 0.12345, change: -2, offHigh: 0, yearChange: null, combined: 91 },
    { symbol: "A", loadFailed: true },
  ]);
  assert.equal(csv, header + '"Z","A, ""B""\nC",91,,,0.12345,-2,,,,0,,,\r\n"A",,,,,,,,,,,,,\r\n');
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

test("visible rows include partial rows and stop at the end of the result set", () => {
  assert.deepEqual(rowWindow(0, 100, 5000), { start: 0, end: 4 });
  assert.deepEqual(rowWindow(26, 100, 5000), { start: 1, end: 6 });
  assert.deepEqual(rowWindow(124950, 100, 5000), { start: 4998, end: 5000 });
  assert.deepEqual(rowWindow(200, 100, 0), { start: 0, end: 0 });
});

test("the stored close supersedes an intraday quote for that stock, even after a later rebuild", () => {
  const day = "2026-12-21";
  assert.equal(superseded(day), false);
  assert.equal(superseded(day, { priceDay: "2026-12-18", partial: false }), false);
  assert.equal(superseded(day, { priceDay: day, partial: true }), false);
  assert.equal(superseded(day, { priceDay: day, partial: false }), true);
  assert.equal(superseded(day, { priceDay: "2026-12-22", partial: true }), true);
});

test("growth from before the latest results stays blank until their figures are in", () => {
  const values = { epsChange0: 40, salesChange0: 30 };
  const csv = (awaiting?: boolean) => tableCsv([{ symbol: "X", awaiting, values }], ["symbol", "epsChange0", "salesChange0"]).split("\r\n")[1];
  assert.equal(csv(), '"X",40,30');
  assert.equal(csv(true), '"X",,');
});

test("letters sort best first, with stocks that have none last either way", () => {
  const rows = ["A", "E", null, "B+", "A+", "B-", "A-", "B"].map((business) => ({ symbol: String(business), values: { business } }));
  const sorted = (down: boolean) => rows.toSorted((a, b) => compare(a, b, { key: "business", down })).map((r) => r.symbol).join(" ");
  assert.equal(sorted(false), "A+ A A- B+ B B- E null");
  assert.equal(sorted(true), "E B- B B+ A- A A+ null");
});

test("a second price starts from the stored values, not from the first", () => {
  const stored = { values: { price: 100, marketValue: 1000, offHigh: -5 }, priceDay: "2026-12-21" };
  const at = (row: Rated, price: number) => withQuote(row, stored, { price, change: price - 100, day: "2026-12-22" });
  const row = { symbol: "A", values: stored.values };
  assert.deepEqual(at(at(row, 120), 90), at(row, 90));
  assert.equal(withQuote(row, stored), row);
});
