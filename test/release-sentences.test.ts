// What the sixth reader learned: a figure belongs to the period named with it, and is of all that was earned.
import assert from "node:assert/strict";
import { test } from "node:test";
import { saidInText } from "../src/shared/release-prose.ts";
import { releaseEps } from "../src/shared/release-eps.ts";
import { rowKind } from "../src/shared/release-periods.ts";

const table = (...rows: string[]) => `<table>${rows.map((row) => `<tr>${row.split("|").map((cell) => {
  const [, span = "1", text] = /^(?:(\d):)?(.*)$/.exec(cell)!;
  return `<td colspan="${span}">${text}</td>`;
}).join("")}</tr>`).join("")}</table>`;
const read = (html: string, now: number | null, before: number | null, more = {}) => releaseEps(html, { end: "2026-09-30", official: { now, before }, number: 3, ...more });

test("the fourth quarter's figure isn't the full year's, and each is found by its own name", () => {
  const both = (text: string, quarter: [number, number | null], year: [number, number | null]) =>
    assert.deepEqual([saidInText(text, quarter[0], 3), saidInText(text, year[0], 12)], [quarter[1], year[1]], text);
  // As Cooper, Plexus, BK Technologies and Regeneron write it.
  both("• Fourth quarter 2026 GAAP diluted earnings per share (EPS) of $0.58, up 37%. Fiscal 2026 GAAP diluted EPS of $3.08, up 65%. • Fourth quarter 2026 non-GAAP diluted EPS of $1.08, down 6%. Fiscal 2026 non-GAAP diluted EPS of $4.54, up 10%.", [0.58, 1.08], [3.08, 4.54]);
  both("• Reports fiscal fourth quarter revenue of $1.427 billion and GAAP diluted EPS of $2.51. • Reports fiscal 2026 revenue of $4.965 billion and GAAP diluted EPS of $7.41. • Reports fiscal fourth quarter non-GAAP operating margin of 6.7% and non-GAAP diluted EPS of $2.84, excluding $0.33 of expense. • Reports fiscal 2026 non-GAAP operating margin of 6.2% and non-GAAP diluted EPS of $8.97.", [2.51, 2.84], [7.41, 8.97]);
  both("● Earnings: 4Q25 Diluted EPS of $1.05, compared to $0.93 in 4Q24; full year 2025 Diluted EPS of $3.44, up from $2.25 in 2024. ● Adjusted Earnings: 4Q25 non-GAAP diluted adjusted EPS 1 of $1.17, up from $0.61 in 4Q24; full year 2025 non-GAAP diluted adjusted EPS of $4.32, up from $1.84 in 2024.", [1.05, 1.17], [3.44, 4.32]);
  both("GAAP net income per diluted share was $38.34 for the full year 2024, compared to $34.77 for the full year 2023. Non-GAAP net income per diluted share was $12.07 in the fourth quarter of 2024. Non-GAAP net income per diluted share was $45.62 for the full year 2024.", [8.06, null], [38.34, 45.62]);
  both("Fourth quarter diluted EPS of $0.58; full-year diluted EPS of $3.08. Adjusted EPS of $1.08 and $4.54, respectively.", [0.58, null], [3.08, null]);
  both("In the fourth quarter of fiscal 2026, GAAP EPS was $0.58 and adjusted EPS was $1.08.", [0.58, 1.08], [0.58, null]);
});

test("without a period of its own a figure is of the one before it", () => {
  assert.equal(saidInText("Full Year 2024 Highlights • GAAP EPS of $1.22; adjusted EPS of $2.56, up 16%.", 1.22, 12), 2.56);
});

test("the official figure of the year before isn't the adjusted one, and a footnote's mark is no second figure", () => {
  const genesco = (now: string, adjusted: string) => `• GAAP EPS was ${now} and Non-GAAP EPS was ${adjusted} 1 versus GAAP EPS of ($1.79) and Non-GAAP EPS of ($1.14) last year 2`;
  assert.equal(saidInText(genesco("$0.32", "($0.83)"), 0.32), -0.83);
  assert.equal(saidInText(genesco("($1.42)", "($2.18)"), -1.42), -2.18);
  assert.equal(saidInText("Diluted EPS was $6.52, an increase in adjusted EPS of 12.9% from prior year EPS of $6.20.", 6.52), null);
  assert.equal(saidInText("Diluted EPS of $1.06 and adjusted EPS of $1.56 1.20 1.10", 1.06), null, "a row of a table");
});

test("fee-related earnings are a part of what was earned", () => {
  assert.equal(saidInText("It reported earnings per share attributable to common stockholders of ($0.20) and Non-GAAP Fee-Related Earnings per share of ($0.04).", -0.2), null);
  assert.equal(rowKind("Fee-Related Earnings per share - diluted"), null);
});

const HEADS = ["|2:Three Months Ended September 30,", "|2026|2025"];

test("a table of the discontinued operations alone isn't of the company", () => {
  const whole = table(...HEADS, "Diluted EPS|1.22|1.63", "Adjusted diluted EPS from continuing operations|2.56|2.20");
  const gone = table(...HEADS, "Discontinued operations, net of tax|4,496|300", "Restructuring|15|2", "Adjusted diluted earnings per share|0.34|0.10");
  assert.deepEqual(read(whole + gone, 1.22, 1.63).adjusted, { now: 2.56, before: 2.2 });
});

test("a sentence about the outlook that ends right above a table says nothing of it", () => {
  const rows = table(...HEADS, "Diluted EPS|0.59|0.49", "Adjusted diluted EPS|0.66|0.54");
  assert.equal(read(`<p>It reported results and reaffirmed its full year guidance.</p>${rows}`, 0.59, 0.49).adjusted.now, 0.66);
  assert.equal(read(`<p>Reconciliation of full year guidance:</p>${rows}`, null, null).adjusted.now, null);
});

test("numbers of shares under the names of earnings per share aren't earnings", () => {
  const html = table(...HEADS, "GAAP EPS - diluted|8.06|10.19", "Non-GAAP EPS - diluted|12.07|11.86", "Shares used in calculating:||", "Non-GAAP EPS - diluted|115.1|115.2");
  assert.deepEqual(read(html, 8.06, 10.19).adjusted, { now: 12.07, before: 11.86 });
});

test("a table of the year before alone isn't taken for the newest", () => {
  const html = table(...HEADS, "Diluted EPS|1.96|2.22") + table("|Three Months 2025", "Adjusted diluted EPS|3.19");
  assert.equal(read(html, 1.96, 2.22).adjusted.now, null);
  assert.equal(rowKind("MTM-adjusted diluted EPS1")?.basis, "adjusted");
});

test("\"respectively\" counts only for a figure that is one of the pair", () => {
  // As Turning Point, FB Financial, Aramark, Concentra, National HealthCare and Avient write it.
  assert.equal(saidInText("Diluted EPS of $0.18 and Adjusted Diluted EPS of $0.23 compared to $0.79 and $0.98 respectively, in the same period one year ago", 0.18), 0.23);
  assert.equal(saidInText("Reports Q3 Diluted EPS of $1.20, Adjusted Diluted EPS* of $1.21 Annualized growth of loans and deposits of 9.7% and 8.8%, respectively", 1.2), 1.21);
  assert.equal(saidInText("• GAAP EPS +34% to $0.36; Adjusted EPS +29% 1 to $0.52 ◦ GAAP EPS and Adjusted EPS growth would have been +55% and +43%, respectively", 0.36), 0.52);
  assert.equal(saidInText("Earnings per share of $0.52 and Adjusted Earnings per Share of $0.54, an increase of 36.8% and 33.3% over prior year, respectively", 0.52), 0.54);
  assert.equal(saidInText("GAAP diluted earnings per share were $2.54 and $1.52 for the quarters ending June 30, 2026 and 2025, respectively. Adjusted diluted earnings per share were $1.74 and $1.65 for the quarters ending June 30, 2026 and 2025, respectively.", 2.54), 1.74);
  assert.equal(saidInText("• Fourth quarter and full-year GAAP EPS of $0.18 and $0.89 compared to $0.52 and $1.84 in the prior year • Fourth quarter adjusted EPS of $0.56 represents 14% growth", 0.18), 0.56);
  assert.equal(saidInText("GAAP EPS was $1.08. GAAP and adjusted EPS were $1.08 and $1.20, respectively.", 1.08), null, "the first is the official one");
});

test("a range, a change, the side compared with and a part of the company are no second figure", () => {
  assert.equal(saidInText("GAAP net loss per share was $0.28. Non-GAAP net loss per share was $0.06, compared to non-GAAP net loss per share of $0.09 in the first quarter of fiscal 2024.", -0.28), -0.06);
  const year = (text: string, known: number) => saidInText(text, known, 12);
  assert.equal(year("Diluted EPS for fiscal 2025 rose to $2.40; adjusted EPS decreased 13.9% to $2.30 ● The company is providing fiscal 2026 guidance: o Adjusted EPS between $1.70 and $1.85", 2.4), 2.3);
  assert.equal(saidInText("Diluted EPS of $7.89 ◦ Adjusted EPS increased by $0.70", 7.89), null);
  assert.equal(year("Full year diluted earnings per share were $4.26. Full year Fiscal 2025 diluted earnings per share increased 13% versus full year Fiscal 2024 adjusted diluted earnings per share of $3.76", 4.26), null);
  assert.equal(year("Full year 2025 earnings per diluted share of $9.97 and non-GAAP earnings per diluted share of $13.20; full year 2025 non-GAAP earnings per diluted share for the Outdoor Business of $14.58", 9.97), 13.2);
});

test("a pair and a word further off don't hide the newest figure", () => {
  // As Hub Group and LeMaitre write it.
  const hub = "Q4 Diluted earnings per share (EPS) presented post-split of $0.46 and $2.62 for the full year. Q4 adjusted EPS (non-GAAP) of $0.54 and $2.68 for full year";
  assert.deepEqual([saidInText(hub, 0.46), saidInText(hub, 2.62, 12)], [0.54, null]);
  assert.equal(saidInText("Reconciliation between GAAP and Non-GAAP earnings per share growth: For the three months ended September 30, 2026 Earnings per share as reported $ 0.65 Adjusted earnings per share $ 0.67", 0.65), 0.67);
  assert.equal(saidInText("EPS of $4.10 and $3.90 for fiscal 2026 and 2025. Adjusted EPS of $4.50 and $4.20 for fiscal 2026 and 2025.", 4.1, 12), 4.5);
});

test("between two amounts or two names is no figure of the quarter, but for a reconciliation between them", () => {
  for (const said of [
    "For the full year, adjusted EPS to be between approximately $1.70 and $1.85.", "Full year adjusted EPS is seen between a loss of $0.10 and $0.05.", "Adjusted EPS to be between US$1.70 and US$1.85.",
    "The difference between GAAP and adjusted EPS of $0.10 for the third quarter is restructuring.", "The difference between EPS and adjusted EPS was $0.10 in the third quarter.",
  ]) assert.deepEqual([saidInText(`Full year EPS was $1.60. ${said}`, 1.6, 12), saidInText(`Third quarter EPS of $0.40. ${said}`, 0.4)], [null, null], said);
  assert.equal(saidInText("Fourth quarter EPS of $0.40. Following a strong fourth quarter, adjusted EPS was $1.90 and $1.70 for the full year 2026 versus 2025.", 0.4), null);
});
