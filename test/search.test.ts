import assert from "node:assert/strict";
import { test } from "node:test";
import { search } from "../src/server/symbols.ts";

const list = [
  ["^GSPC", "S&P 500"], ["JPM", "JP Morgan Chase & Co."], ["MCD", "McDonald's Corporation"], ["XOM", "ExxonMobil Corporation"],
  ["KO", "The Coca-Cola Company"], ["KOF", "Coca Cola Femsa"], ["BRK.B", "Berkshire Hathaway Inc."], ["GOOGL", "Alphabet Inc."],
  ["SPGI", "S&P Global Inc."], ["LOW", "Lowe's Companies, Inc."], ["T", "AT&T Inc."],
].map(([symbol, name]) => ({ symbol: symbol!, name: name!, exchange: "" }));
const found = (q: string) => search(list, q).map((s) => s.symbol);

test("names are found however they're spaced and punctuated", () => {
  for (const [q, symbol] of [["jpmorgan", "JPM"], ["mcdonalds", "MCD"], ["lowes", "LOW"], ["exxon mobil", "XOM"], ["at&t", "T"], ["brk-b", "BRK.B"], ["google", "GOOGL"]]) {
    assert.equal(found(q!)[0], symbol, q);
  }
  assert.deepEqual(found("coca cola"), ["KOF", "KO"]);
  assert.ok(found("s&p 500").includes("^GSPC"));
  assert.deepEqual(found("&"), ["T", "JPM", "SPGI", "^GSPC"]);
});
