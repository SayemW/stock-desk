import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COLUMNS, GROWTH_COLUMNS, faults, summary } from "../scripts/releases-check.ts";
import { growthLine } from "../scripts/releases-growth.ts";
import { csvLine } from "../scripts/releases-trial.ts";

const HEAD = COLUMNS.map(([name]) => name).join(",");
const FILING = "https://www.sec.gov/Archives/edgar/data/1/000000000126000001/ex99-1.htm";
const table = (...rows: string[]) => [HEAD, ...rows, ""].join("\n");

test("a table of figures passes, with blanks where a release gives none", () => {
  const csv = table(`AAA,2026-09-30,1.25,-0.4,1.1,-0.52,${FILING},table: diluted`, `BRK.B,,,,,,,no release found`);
  assert.deepEqual(faults(csv), []);
  assert.equal(summary(csv), "2 rows for 2 companies; adjusted EPS in 1 (1 companies), with the year before in 1; 1 without a quarter. 0 quarters are given again a year later: 0 the same, 0 far apart (0 companies), 0 of them with the other sign alone.");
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

test("a figure of a million a share, from before many reverse splits, is left out, and the table passes", () => {
  const row = csvLine({ symbol: "AAA", quarter: "2024-09-30", adjusted: { now: -999_999.5, before: null }, official: { now: -8_895_800_000, before: 1_000_000 }, filing: FILING, how: "found" });
  assert.equal(row, `AAA,2024-09-30,-999999.5,,,,${FILING},found`);
  assert.deepEqual(faults(table(row)), []);
  const none = { end: null, now: null, then: null };
  const growth = growthLine("AAA", { quarters: { end: "2024-09-30", now: 0, then: -2_363_222.4 }, year: none, filings: [], how: "found" });
  assert.equal(growth, "AAA,2024-09-30,0,,,,,,found");
  assert.deepEqual(faults([GROWTH_COLUMNS.map(([name]) => name).join(","), growth, ""].join("\n")), []);
});

const workflow = (name: string) => readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");

test("the address goes to one step of each workflow, which no pull request can start", () => {
  for (const name of ["releases-trial", "releases-all"]) {
    const text = workflow(name);
    assert.equal(text.match(/secrets\./g)?.length, 1);
    assert.match(text, /^on:\n {2}workflow_dispatch:\n( {4}.*\n)+permissions:\n {2}contents: read\n/m);
    assert.match(text, /^ {4}if: github\.ref == 'refs\/heads\/main'$/m);
  }
});

test("the long run and the daily build wait for each other, and the daily build only takes over what the other has read", () => {
  const group = (text: string) => /^concurrency:\n((?: {2}.*\n)+)/m.exec(text)?.[1]?.replace(/^ {2}#.*\n/gm, "");
  assert.equal(group(workflow("releases-all")), "  group: daily-data\n  queue: max\n");
  // Only the build's job, as the upload after it has a queue of its own.
  assert.match(workflow("daily"), /\n {2}build:\n(?: {4}#.*\n)* {4}concurrency:\n {6}group: daily-data\n(?: {6}#.*\n)* {6}queue: max\n/);
  // And neither keeps what may still have prices in it.
  for (const name of ["daily", "releases-all"]) {
    assert.match(workflow(name), /- id: keep\n.*\n {8}run: .* scripts\/daily-keep\.ts\n(?: {6}#.*\n)?.*steps\.keep\.outcome == 'success'\n {8}uses: actions\/cache\/save@v4\n/);
  }
  // Moved away before the build's own store comes to the same folder.
  assert.match(workflow("daily"), /restore-keys: releases-all-\n.*\n {8}run: if \[ -d data \]; then mv data read-before; fi\n(?: {6}#.*\n)?.*\n {8}uses: actions\/cache\/restore@v4\n/);
  assert.match(workflow("daily"), /READ_BEFORE: read-before\/stock-desk\.sqlite\n/);
});
