import assert from "node:assert/strict";
import { test } from "node:test";
import { tabToShow, type Shown } from "../src/web/tree.ts";

test("the tab stays as chosen until something under another one fills the table", () => {
  const list: Shown = { key: "lists 1", tab: "Lists" }, report: Shown = { key: "reports new-highs", tab: "Reports" };
  // The page opens on the tab it was left with, whatever loads first.
  assert.equal(tabToShow("Screens", null, list), "Screens");
  // Looking under another tab changes nothing in the table, so it isn't taken back.
  assert.equal(tabToShow("Reports", list, list), "Reports");
  assert.equal(tabToShow("Lists", list, report), "Reports");
  assert.equal(tabToShow("Reports", report, null), "Reports");
});
