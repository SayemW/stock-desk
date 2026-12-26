// Ways to lay out a release that the fifth reader learned: titles over the whole table, sentences, labels among the figures.
import assert from "node:assert/strict";
import { test } from "node:test";
import { saidInText } from "../src/shared/release-prose.ts";
import { releaseEps } from "../src/shared/release-eps.ts";

/** Rows of cells; "2:Text" takes two columns. */
const table = (...rows: string[]) => `<table>${rows.map((row) => `<tr>${row.split("|").map((cell) => {
  const [, span = "1", text] = /^(?:(\d):)?(.*)$/.exec(cell)!;
  return `<td colspan="${span}">${text}</td>`;
}).join("")}</tr>`).join("")}</table>`;
const read = (html: string, now: number | null, before: number | null) => releaseEps(html, { end: "2026-09-30", official: { now, before }, number: 3 });
const HEADS = ["|2:Three Months Ended September 30,", "|2026|2025"];

test("a title that speaks of adjusted figures doesn't make the official one below it adjusted", () => {
  const html = table("|2:Non-GAAP Earnings Per Share", "|Q3 2026|Q3 2025", "Diluted earnings per share|0.06|0.11", "Impairment|0.05|0.01", "Non-GAAP earnings per share|0.10|0.12");
  const { adjusted, official } = read(html, 0.06, 0.11);
  assert.deepEqual([adjusted, official], [{ now: 0.1, before: 0.12 }, { now: 0.06, before: 0.11 }]);
  // Over some of the columns it does.
  const beside = table("|2:As reported|2:Non-GAAP", "|Q3 2026|Q3 2025|Q3 2026|Q3 2025", "Diluted earnings per share|0.06|0.11|0.10|0.12");
  assert.deepEqual(read(beside, 0.06, 0.11).adjusted, { now: 0.1, before: 0.12 });
});

test("a sentence gives the adjusted figure right behind the official one that's known", () => {
  assert.equal(saidInText("GAAP EPS of $1.06; adjusted EPS of $1.56, up 12%.", 1.06), 1.56);
  assert.equal(saidInText("Net earnings per diluted share as reported (EPS) were $12.29, compared with $10.57 a year ago. Adjusted EPS was $12.57, over the prior-year amount of $11.15.", 12.29), 12.57);
  assert.equal(saidInText("EPS was $1.06, compared with EPS of $0.90 a year ago. Adjusted EPS was $1.56.", 1.06), null, "it stands behind the year before's");
  assert.equal(saidInText("Net loss per share was $0.32. Adjusted net loss was $3.0 million and adjusted net loss per share was $0.02.", -0.32), -0.02);
  assert.equal(saidInText("Reported loss per share of ($0.32), and adjusted earnings per share of $0.36.", -0.32), 0.36);
});

test("a sentence isn't taken where it's of something else, or not alone", () => {
  const none = (text: string, known: number | null = 1.06) => assert.equal(saidInText(text, known), null, text);
  none("GAAP EPS of $1.06; adjusted EPS of $1.56.", 1.1);
  none("GAAP EPS of $1.06; adjusted EPS of $1.56.", null);
  none("GAAP EPS of $1.06; adjusted EPS guidance of $1.56.");
  none("GAAP EPS of $1.06; adjusted EPS of $1.56 to $1.66.");
  none("GAAP EPS of $1.06. Adjusted EPS of $1.56. Third quarter: EPS of $1.06 and adjusted EPS of $1.65.");
  none("GAAP EPS of $1.06; adjusted net income per share: basic was $1.60.");
  none("Loss per share of $1.06, and adjusted earnings per share, excluding certain tax impacts, of $0.36.", -1.06);
  // The rows of a table, read as a text.
  none("Earnings per diluted share $ 1.06 $ 0.90 Adjusted earnings per diluted share $ 1.56 $ 1.20");
});

test("a sentence fills what the tables leave open, and puts a table in doubt that says otherwise", () => {
  const said = "<p>GAAP EPS of $1.06; adjusted EPS of $1.56, up 12%.</p>", rows = [...HEADS, "Diluted EPS|1.06|0.90"];
  const alone = read(said + table(...rows), 1.06, 0.9);
  assert.deepEqual([alone.adjusted, alone.official, alone.how], [{ now: 1.56, before: null }, { now: 1.06, before: 0.9 }, "In the text: One side only: a sentence: adjusted EPS"]);
  assert.deepEqual(read(said + table(...rows, "Adjusted diluted EPS|1.56|1.40"), 1.06, 0.9).adjusted, { now: 1.56, before: 1.4 });
  const other = read(said + table(...rows, "Adjusted diluted EPS|1.65|1.40"), 1.06, 0.9);
  assert.deepEqual([other.adjusted.now, other.how], [null, "not sure: its text gives another adjusted figure than its tables"]);
});

test("under a day the quarter's figures count though SEC has another official one, but not a column of the year before", () => {
  const html = table(...HEADS, "Diluted EPS from continuing operations|0.50|0.40", "Adjusted diluted EPS|0.60|0.45");
  const found = read(html, 0.42, 0.23);
  assert.deepEqual([found.adjusted, found.how], [{ now: 0.6, before: 0.45 }, "Unchecked: Adjusted diluted EPS"]);
  assert.match(read(html, 0.7, 0.5).how, /^not sure: its official EPS/);
});

test("the year before \"as adjusted\" beside a bare year is the official figure by today's rules", () => {
  const html = table(HEADS[0]!, "|2026|2025 (As Adjusted)", "Net income per share, diluted|0.03|(0.03)", "Adjusted non-GAAP income per share|0.04|(0.01)");
  assert.deepEqual(read(html, 0.03, -0.03).adjusted, { now: 0.04, before: -0.01 });
});

test("a second label may stand among a row's figures, and units among its rows", () => {
  const html = table("|Three Months Ended September 30, 2026||Nine Months Ended September 30, 2026", "GAAP diluted EPS|1.06|GAAP diluted EPS|2.90", "Adjusted diluted EPS|1.56|Adjusted diluted EPS|4.10");
  assert.equal(read(html, 1.06, 0.9).adjusted.now, 1.56);
  const units = table(...HEADS, "Revenue|100|90", "3:(in thousands, except per share data)", "Diluted EPS|1.06|0.90", "Adjusted diluted EPS|1.56|1.40");
  assert.deepEqual(read(units, 1.06, 0.9).adjusted, { now: 1.56, before: 1.4 });
});

test("what a company hopes for isn't what it earned, and a dash beside a dollar sign is nought", () => {
  const rows = [...HEADS, "Diluted EPS|1.06|0.90", "Adjusted diluted EPS|1.56|1.40"];
  assert.equal(read(`<p>Reconciliation of fourth quarter guidance:</p>${table(...rows)}`, null, null).adjusted.now, null);
  assert.equal(read(table(...rows), null, null).adjusted.now, 1.56);
  assert.deepEqual(read(table(...HEADS, "Diluted EPS|1.06|0.90", "Adjusted diluted EPS|1.56|$ —"), 1.06, 0.9).adjusted, { now: 1.56, before: 0 });
});

test("where tables disagree, those with the official figure that's known count", () => {
  const all = table(...HEADS, "Diluted EPS|1.06|0.90", "Adjusted diluted EPS|1.56|1.40"), part = table(...HEADS, "Diluted EPS|0.80|0.70", "Adjusted diluted EPS|1.20|1.10");
  assert.deepEqual(read(all + part, 1.06, 0.9).adjusted, { now: 1.56, before: 1.4 });
  assert.match(read(all + part, null, null).how, /^not sure: several/);
});

test("in a text a comparable figure counts only where there's no plainly adjusted one", () => {
  const official = "Diluted earnings per share $ 1.06 $ 0.90 18", comparable = "Comparable non-GAAP diluted earnings per share $ 1.56 $ 1.40 11";
  assert.deepEqual(read(`<div>${official} ${comparable} end</div>`, 1.06, 0.9).adjusted, { now: 1.56, before: 1.4 });
  assert.deepEqual(read(`<div>${official} ${comparable} Adjusted diluted earnings per share $ 1.60 $ 1.44 11 end</div>`, 1.06, 0.9).adjusted, { now: 1.6, before: 1.44 });
});
