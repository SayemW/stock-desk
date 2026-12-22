import assert from "node:assert/strict";
import test from "node:test";
import { upToWhite } from "../src/web/chart-picture.ts";
import { shrink } from "../src/web/print.ts";

test("a table wider than the sheet shrinks until its last column fits, a narrower one stays", () => {
  assert.equal(shrink(700), 1);
  assert.equal(shrink(980), 1);
  assert.equal(Math.round(shrink(2400) * 2400), 980);
});

test("the page's background and what is added to it make white", () => {
  assert.equal(upToWhite("#fbfaf7"), "#040508");
  assert.equal(upToWhite("#ffffff"), "#000000");
});
