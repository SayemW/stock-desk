import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COLUMNS, faults, summary } from "../scripts/releases-check.ts";

const HEAD = COLUMNS.map(([name]) => name).join(",");
const FILING = "https://www.sec.gov/Archives/edgar/data/1/000000000126000001/ex99-1.htm";
const table = (...rows: string[]) => [HEAD, ...rows, ""].join("\n");

test("a table of figures passes, with blanks where a release gives none", () => {
  const csv = table(`AAA,2026-09-30,1.25,-0.4,1.1,-0.52,${FILING},table: diluted`, `BRK.B,,,,,,,no release found`);
  assert.deepEqual(faults(csv), []);
  assert.equal(summary(csv), "2 rows for 2 companies; adjusted EPS in 1 (1 companies), with the year before in 1; 1 without a quarter.");
});

test("text of a release, a person's address and other columns don't, and aren't repeated", () => {
  const bad = {
    "line 2: how": `AAA,,,,,,,ask someone@example.com`,
    "line 2: filing": `AAA,,,,,,https://example.com/a,found`,
    "line 2: adjusted": `AAA,2026-09-30,$1.25,,,,,found`,
    "line 2: not 8 cells": `AAA,,,,,,,"Record results, says the company"`,
  };
  for (const [fault, row] of Object.entries(bad)) assert.deepEqual(faults(table(row)), [fault]);
  assert.deepEqual(faults(table(`AAA,,,,,,,${"long ".repeat(30)}`)), ["line 2: how"]);
  assert.deepEqual(faults("symbol,text\nAAA,x"), ["line 1: not the agreed columns"]);
  assert.deepEqual(faults(table()), ["no rows"]);
});

test("the address goes to one step of the workflow, which no pull request can start", () => {
  const workflow = readFileSync(new URL("../.github/workflows/releases-trial.yml", import.meta.url), "utf8");
  assert.equal(workflow.match(/secrets\./g)?.length, 1);
  assert.match(workflow, /^on:\n {2}workflow_dispatch:\n( {4}.*\n)+permissions:\n {2}contents: read\n/m);
});
