// Slides with only their text behind them: a row's figures by the headings over it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { columnsOver, placesUnder } from "../src/shared/release-columns.ts";
import { isSaidToo, releaseEps } from "../src/shared/release-eps.ts";

const asked = { end: "2026-09-30", number: 3 };
const read = (text: string, more = {}) => releaseEps(`<div>${text}</div>`, { ...asked, official: { now: null, before: null }, ...more }).adjusted;
const ROWS = "Net revenues $ 1,201 $ 1,063 Adjusted earnings per share";
const NONE = { now: null, before: null };

test("the quarter and the one a year before are found by the headings, in any order", () => {
  assert.deepEqual(read(`(in millions) 3Q'25 2Q'26 3Q'26 YTD'25 YTD'26 ${ROWS} $2.17 $2.11 $2.07 $5.91 $6.12 end`), { now: 2.07, before: 2.17 });
  assert.deepEqual(read(`3Q'25 3Q'26 3Q'25 YTD 3Q'26 YTD ${ROWS} $ 1.41 $ 1.78 $ 3.75 $ 4.80 end`), { now: 1.78, before: 1.41 });
  assert.deepEqual(read(`3Q'25 3Q'26 YTD 3Q'25 YTD 3Q'26 ${ROWS} $ 0.96 $ 1.12 $ 3.01 $ 3.08 end`), { now: 1.12, before: 0.96 });
  assert.deepEqual(read(`3Q'26 2Q'26 1Q'26 4Q'25 3Q'25 ${ROWS} $ 0.24 $ 0.22 $ 0.19 $ 0.24 $ 0.22 end`), { now: 0.24, before: 0.22 });
});

test("years alone are of the months named over them", () => {
  const heads = "Three months ended September 30, Nine months ended September 30, $ in thousands 2026 2025 % Change 2026 2025 % Change";
  assert.deepEqual(read(`${heads} ${ROWS} $1.26 $1.19 6 $3.79 $3.31 15 end`), { now: 1.26, before: 1.19 });
  assert.deepEqual(read(`Three months ended September 30, 2026 2025 ${ROWS} $1.26 $1.19 end`), { now: 1.26, before: 1.19 });
  // Of another quarter, or nobody says which.
  for (const over of ["Three months ended June 30,", "Three months ended December 31,", "Three months ended", "Nine months ended September 30,"]) assert.deepEqual(read(`${over} 2026 2025 ${ROWS} $1.26 $1.19 end`), NONE, over);
  assert.equal(columnsOver("Total 2026 2025 2026 2025 "), null, "nothing says of how many months");
});

test("a fiscal quarter is of the year that ends later", () => {
  const second = { number: 2 };
  assert.deepEqual(read(`2Q'26 1Q'27 2Q'27 ${ROWS} $ 0.54 $ 0.48 $ 0.66 end`, second), { now: 0.66, before: 0.54 });
  assert.deepEqual(read(`2Q'25 1Q'26 2Q'26 ${ROWS} $ 0.54 $ 0.48 $ 0.66 end`, second), NONE);
});

test("nothing is taken where the headings don't fit the row, or rows disagree", () => {
  const heads = "3Q'25 2Q'26 3Q'26";
  assert.deepEqual(read(`${heads} ${ROWS} $ 1.41 $ 1.78 end`), NONE);
  assert.deepEqual(read(`${heads} ${ROWS} $ 1.41 $ 1.50 $ 1.78 Net loss 1 2 3 Adjusted earnings per share $ 1.41 $ 1.50 $ 1.79 end`), NONE);
  assert.deepEqual(read(`3Q'26 3Q'26 3Q'25 ${ROWS} $ 1.41 $ 1.50 $ 1.78 end`), NONE);
  assert.equal(placesUnder("3Q'25 3Q'26", 2, { ...asked, months: 12 }), null);
});

test("a row that names its own period isn't read by headings further up", () => {
  const heads = "Q1 2025 Q1 2024 GAAP net income $ 100 $ 109", first = { end: "2025-03-31", number: 1 };
  assert.deepEqual(read(`${heads} 2024 Non-GAAP diluted EPS (3) $3.14 $0.91 Q1 Q2 Q3 Q4 2025 end`, first), NONE);
  assert.deepEqual(read(`${heads} Non-GAAP diluted EPS (3) $0.91 $1.21 end`, first), { now: 0.91, before: 1.21 });
});

test("where a sentence says the figure of the slides too, the reading says so, and another figure leaves none", () => {
  const slides = `<div>3Q'25 3Q'26 ${ROWS} $ 1.48 $ 1.42 end</div>`, of = (html: string) => releaseEps(html, { ...asked, official: { now: 1.10, before: null } });
  const both = (said: string) => of(`<p>Third quarter diluted earnings per share were $1.10, and adjusted earnings per share were $${said}.</p>${slides}`);
  assert.deepEqual([isSaidToo(both("1.42").how), both("1.42").adjusted], [true, { now: 1.42, before: 1.48 }]);
  assert.deepEqual(both("1.62").adjusted, NONE);
  assert.equal(isSaidToo(of(slides).how), false);
});

test("a row that ends in 'Basic' is of basic shares, whatever stands before it", () => {
  const first = { end: "2025-03-31", number: 1 }, heads = "1Q'24 1Q'25 Net revenues $ 6 $ 10 Diluted figures leave out the warrants. Adjusted income (loss) per share attributable to common shareholders";
  assert.deepEqual(read(`${heads} Basic $ (0.23) $ 0.12 Diluted $ (0.23) $ (0.10) end`, first), NONE);
  assert.deepEqual(read(`${heads} Basic and diluted $ (0.23) $ (0.12) end`, first), { now: -0.12, before: -0.23 });
  assert.deepEqual(read(`${heads} Diluted and basic $ (0.23) $ (0.12) end`, first), { now: -0.12, before: -0.23 });
  const row = "Diluted figures leave out the warrants. Adjusted loss per share, Basic $ (0.30) $ (0.37) 1", official = { now: -1.05, before: -0.25 };
  assert.deepEqual(read(`Diluted loss per share $ (0.25) $ (1.05) 9 ${row} end`, { official }), NONE);
});

test("where a table has the row, the text around it isn't read by headings", () => {
  const row = "<tr><td>Adjusted diluted EPS</td><td>1.56</td><td>1.40</td></tr>";
  assert.deepEqual(read(`<p>Reconciliation of fourth quarter guidance:</p><table><tr><td></td><td>Q3 2026</td><td>Q3 2025</td></tr>${row}</table>`), NONE);
});
