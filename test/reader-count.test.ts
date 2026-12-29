import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { rowsFor } from "../scripts/reader-count.ts";
import { gather, mayDiffer, pageIn } from "../scripts/reader-pages.ts";
import type { Period } from "../src/shared/types.ts";

const table = (...rows: string[]) => `<table>${rows.map((r) => `<tr>${r.split("|").map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
const index = table("1|Results|ex991.htm|EX-99.1");
const release = (quarter: string, label: string) => table(`|Q${quarter[1]} 2026|Q${quarter[1]} 2025`, "Diluted EPS|1.06|0.90", `${label}|1.56|1.40`);
const ENDS = ["2026-03-31", "2026-06-30", "2026-09-30"];
const quarters = ENDS.map((end) => ({ end, eps: 1.06 }) as Period), years = [{ end: "2025-12-31", eps: 4 } as Period];
const filings = [{ accn: "0000000001-26-000003", filed: "2026-10-30" }, { accn: "0000000001-26-000002", filed: "2026-07-30" }];

function source(label: string) {
  const asked: string[] = [];
  const text = async (url: string) => { asked.push(url); return url.endsWith("-index.htm") ? index : release(url.includes("26000003") ? "Q3" : "Q2", label); };
  return { asked, filings: async () => filings, text, figures: async () => ({ quarters, years }) };
}
const one = { symbol: "AAA", cik: 1, ends: ENDS };

test("of a company with a full pair only the newest quarter's release is fetched, each page once", async () => {
  const from = source("Adjusted diluted EPS"), folder = mkdtempSync(join(tmpdir(), "pages-"));
  const listed = (await gather({ ...one, full: true }, folder, from))!;
  assert.deepEqual([listed.whole, listed.filings.length, from.asked.length], [false, 1, 2]);
  await gather({ ...one, full: true }, folder, from);
  assert.equal(from.asked.length, 2);
  const { rows, growth } = await rowsFor(listed, { quarters, years }, pageIn(folder), "2026-11-10");
  assert.deepEqual([rows.map((r) => r.adjusted), growth], [[{ now: 1.56, before: 1.4 }], null]);
});

test("where another reader may find more all releases are fetched and read", async () => {
  const from = source("Adjusted diluted EPS"), folder = mkdtempSync(join(tmpdir(), "pages-"));
  const listed = (await gather({ ...one, full: false }, folder, { ...from, text: async (url) => `${await from.text(url)}${url.endsWith("-index.htm") ? "" : "<p>Adjusted earnings per share rose.</p>"}` }))!;
  assert.deepEqual([listed.whole, listed.filings.length, from.asked.length], [true, 2, 4]);
  const { rows, growth } = await rowsFor(listed, { quarters, years }, pageIn(folder), "2026-11-10");
  assert.deepEqual(rows.map((r) => r.quarter), ["2026-09-30", "2026-06-30"]);
  assert.ok(growth);
  assert.equal(await gather({ ...one, full: true }, folder, { ...from, filings: async () => [] }), null);
});

test("a figure that's there can change only by a name that was left out", () => {
  assert.equal(mayDiffer(["<p>Adjusted earnings per share of $1.10</p>"], true), false);
  assert.equal(mayDiffer(["<p>Adjusted earnings per share of $1.10</p>"], false), true);
  assert.equal(mayDiffer(["<p>DE per Common Share $1.32</p>"], true), true);
  assert.equal(mayDiffer(["<p>Net income per share of $1.10</p>"], false), false);
});

test("a company named by hand is read whole, by the official figures of all years and not only the published ones", async () => {
  const from = source("Adjusted diluted EPS"), folder = mkdtempSync(join(tmpdir(), "pages-")), published = { quarters: quarters.slice(2), years };
  const listed = (await gather({ ...one, ends: ["2026-09-30"], full: true, named: true }, folder, from))!;
  assert.deepEqual([listed.whole, listed.filings.length, listed.figures?.quarters.length], [true, 2, 3]);
  const { rows } = await rowsFor(JSON.parse(JSON.stringify(listed)) as typeof listed, published, pageIn(folder), "2026-11-10");
  assert.deepEqual(rows.map((r) => [r.quarter, r.adjusted.now]), [["2026-09-30", 1.56], ["2026-06-30", 1.56]]);
});
