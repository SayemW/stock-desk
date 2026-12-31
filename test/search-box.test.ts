import assert from "node:assert/strict";
import { test } from "node:test";
import { meant } from "../src/web/search-box.ts";

const found = ["F", "FA", "FAB", "FAC"].map((symbol) => ({ symbol, name: symbol, exchange: "NYSE" }));

test("of what a search finds the first three are likely meant, and with one letter only the stock that is called so", () => {
  assert.deepEqual(meant("fa", found), ["F", "FA", "FAB"]);
  assert.deepEqual(meant(" f ", found), ["F"]);
  assert.deepEqual(meant("g", found), []);
  assert.deepEqual(meant("fa", []), []);
});
