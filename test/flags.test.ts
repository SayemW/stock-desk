import assert from "node:assert/strict";
import { test } from "node:test";
import { flagStore, readFlags } from "../src/web/flags.ts";
import { tableCsv } from "../src/web/csv.ts";
import { compare } from "../src/web/table-cells.ts";

test("only whole flags from 1 to 5 are read, whatever is in the storage", () => {
  assert.deepEqual([...readFlags('{"A":1,"B":6,"C":0,"D":"2","E":2.5,"F":5}')], [["A", 1], ["F", 5]]);
  for (const raw of [null, "{", "3", "null", "[]"]) assert.equal(readFlags(raw).size, 0);
});

test("the same flag again takes it off, another replaces it, and 0 clears", () => {
  const flags = flagStore(null);
  flags.put("A", 2);
  flags.put("A", 3);
  flags.put("B", 1);
  assert.equal(flags.text(), '{"A":3,"B":1}');
  flags.put("A", 3);
  flags.put("B", 0);
  assert.equal(flags.text(), "{}");
});

test("a filter lets its flags through, and a stock flagged anew stays until another choice or list", () => {
  const flags = flagStore('{"A":1,"B":2}');
  const shown = () => ["A", "B", "C"].filter(flags.shows).join("");
  assert.equal(shown(), "ABC");
  flags.choose(1);
  assert.equal(shown(), "A");
  flags.put("A", 2);
  assert.equal(shown(), "A");
  flags.settle();
  assert.equal(shown(), "");
  flags.choose("any");
  assert.equal(shown(), "AB");
  flags.choose("none");
  assert.equal(shown(), "C");
  flags.put("C", 4);
  assert.equal(shown(), "C");
  flags.choose(null);
  assert.equal(shown(), "ABC");
});

test("all flagged stocks come by flag, then by symbol", () => {
  assert.deepEqual(flagStore('{"C":2,"B":1,"A":2}').all(), ["B", "A", "C"]);
});

test("flags sort by their number with unflagged stocks last, and export under a heading", () => {
  const rows = [{ symbol: "A", flag: null }, { symbol: "B", flag: 3 }, { symbol: "C", flag: 1 }];
  assert.deepEqual(rows.toSorted((a, b) => compare(a, b, { key: "flag", down: false })).map((r) => r.symbol), ["C", "B", "A"]);
  assert.equal(tableCsv(rows, ["symbol", "flag"]), 'Symbol,Flag\r\n"A",\r\n"B",3\r\n"C",1\r\n');
});
