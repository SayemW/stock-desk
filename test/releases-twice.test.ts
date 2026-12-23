import assert from "node:assert/strict";
import { test } from "node:test";
import { COLUMNS } from "../scripts/releases-check.ts";
import { givenTwice, isFar, isTurned, twiceLine } from "../scripts/releases-twice.ts";

const table = (...rows: string[]) => [COLUMNS.map(([name]) => name).join(","), ...rows, ""].join("\n");

test("a quarter's own figure is held against the one given a year later", () => {
  const csv = table(
    "AAA,2026-09-30,1.5,1.2,1.1,1,,found", "AAA,2025-09-30,1.2,0.9,1,0.8,,found", "AAA,2025-06-30,7,6,1,1,,no quarter a year later",
    // Its year has 52 or 53 weeks, and a loss lost its sign.
    "BBB,2026-10-03,0.1,-0.8,,,,found", "BBB,2025-09-27,0.8,,-1,,,misread",
    "CCC,2026-09-30,2,1.03,,,,found", "CCC,2025-09-30,1,,,,,three cents apart",
    "DDD,2026-09-30,2,1.4,,,,found", "DDD,2025-09-30,5.94,6.34,2,,,the outlook",
    "EEE,2026-09-30,2,1.4,,,,found", "EEE,2025-09-30,,,2,,,none", "FFF,,,,,,,no release",
  );
  const all = givenTwice(csv);
  assert.deepEqual(all.map((t) => [t.symbol, t.quarter, t.own, t.later]), [["AAA", "2025-09-30", 1.2, 1.2], ["BBB", "2025-09-27", 0.8, -0.8], ["CCC", "2025-09-30", 1, 1.03], ["DDD", "2025-09-30", 5.94, 1.4]]);
  assert.deepEqual(all.filter(isFar).map((t) => t.symbol), ["BBB", "DDD"]);
  assert.deepEqual(all.filter(isTurned).map((t) => t.symbol), ["BBB"]);
  assert.equal(twiceLine(csv), "4 quarters are given again a year later: 1 the same, 2 far apart (2 companies), 1 of them with the other sign alone.");
});

test("the table of the growth has no quarters to hold against each other", () => {
  assert.deepEqual(givenTwice("symbol,end\nAAA,2026-09-30\n"), []);
});
