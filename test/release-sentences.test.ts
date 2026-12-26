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
