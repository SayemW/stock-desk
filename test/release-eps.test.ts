import assert from "node:assert/strict";
import { test } from "node:test";
import { readTables } from "../src/shared/html-tables.ts";
import { releaseEps, type Pair } from "../src/shared/release-eps.ts";

/** A made-up table: cells parted by "|", "3:" before a cell that covers three columns. */
const table = (...rows: string[]) => `<table>${rows.map((row) => `<tr>${row.split("|").map((cell) => {
  const [, span, text] = /^\s*(?:(\d+):)?(.*?)\s*$/.exec(cell)!;
  return `<td${span ? ` colspan="${span}"` : ""}>${text}</td>`;
}).join("")}</tr>`).join("")}</table>`;
const END = "2026-09-30", UNKNOWN: Pair = { now: null, before: null };
const read = (html: string, official = UNKNOWN, end = END) => releaseEps(html, { end, official });

const QUARTER_AND_YEAR = ["|2:Three Months Ended September 30,|2:Nine Months Ended September 30,", "|2026|2025|2026|2025"];

test("both sides come from the row of the quarter, not from the longer period", () => {
  const { end, adjusted, official, how } = read(table(...QUARTER_AND_YEAR,
    "Net income per share - diluted|$ 0.40|$ (0.10)|$ 1.00|$ 0.30", "Amortization of intangibles|0.12|0.11|0.30|0.33",
    "Non-GAAP net income per share - diluted|$ 0.52|$ 0.41|$ 1.55|$ 1.20"));
  assert.deepEqual([end, adjusted, official], [END, { now: 0.52, before: 0.41 }, { now: 0.4, before: -0.1 }]);
  assert.equal(how, "Unchecked: Non-GAAP net income per share - diluted");
});

test("SEC's way of parting the dollar sign and the bracket from the figure is read", () => {
  const { adjusted } = read(table("|&nbsp;|3:Three Months Ended|&nbsp;|3:Three Months Ended", "|&nbsp;|3:September 30, 2026|&nbsp;|3:September 30, 2025",
    "Adjusted loss per diluted share|&nbsp;|$|(0.05|)|&nbsp;|$|(1,000.25|)"));
  assert.deepEqual(adjusted, { now: -0.05, before: -1000.25 });
});

test("a line above gives the short rows under it their meaning, and basic gives way to diluted", () => {
  const { adjusted, official } = read(table("|2:Quarter Ended", "|Sept. 30, 2026|Sept. 30, 2025", "Earnings per share:", "Basic|0.61|0.51", "Diluted|0.60|0.50",
    "Adjusted earnings per share:", "Basic|0.71|0.66", "Diluted|0.70|0.65"));
  assert.deepEqual([adjusted, official], [{ now: 0.7, before: 0.65 }, { now: 0.6, before: 0.5 }]);
});

test("the basis can stand over the columns, and each quarter in a table of its own", () => {
  const quarter = (day: string, ...eps: string[]) => table(`|3:Three Months Ended ${day}`, "|GAAP|Adjustments|Non-GAAP", `Diluted earnings per share|${eps.join("|")}`);
  const { adjusted, official, how } = read(quarter("September 30, 2026", "0.40", "0.12", "0.52") + quarter("September 30, 2025", "0.35", "0.06", "0.41"));
  assert.deepEqual([adjusted, official], [{ now: 0.52, before: 0.41 }, { now: 0.4, before: 0.35 }]);
  assert.match(how, /Adjusted: Diluted earnings per share$/);
});

test("per share can stand over the column, with the basis as the row", () => {
  const quarter = (day: string, ...rows: string[]) => table(`|2:Three months ended ${day}`, "|Net income|Diluted EPS", ...rows);
  const { adjusted } = read(quarter("September 30, 2026", "GAAP|$ 2,802|$ 2.20", "Restructuring|58|0.05", "Non-GAAP|$ 2,860|$ 2.25")
    + quarter("September 26, 2025", "GAAP|$ 1,374|$ 1.07", "Non-GAAP|$ 1,750|$ 1.36"));
  assert.deepEqual(adjusted, { now: 2.25, before: 1.36 });
});

test("quarters named by number need the official figure that SEC has", () => {
  const html = table("|Q3 FY27|Q3 FY26|Change", "GAAP EPS|$ 0.40|$ 0.35|$ 0.05", "Non-GAAP EPS|$ 0.52|$ 0.41|$ 0.11");
  assert.match(read(html).how, /^not sure: no date/);
  assert.deepEqual(read(html, { now: 0.4, before: 0.35 }).adjusted, { now: 0.52, before: 0.41 });
  assert.match(read(html, { now: 0.9, before: 0.35 }).how, /^not sure: its official EPS/);
});

test("a forecast, a change, a percentage and items between the figures aren't taken", () => {
  const forecast = "<p>Outlook</p>" + table("|2:Three Months Ending December 31, 2026", "|Low|High", "Adjusted diluted EPS|0.60|0.65");
  const items = table("|2:Three Months Ended September 30,|", "|2026|2025|% Change", "Diluted EPS|0.40|0.35|14.29 %", "Effect of taxes per diluted share|0.02|0.01|",
    "Adjusted EBITDA per diluted share|1.10|0.90|", "Adjusted funds from operations per diluted share|1.20|1.00|");
  const { adjusted, official, how } = read(forecast + items);
  assert.deepEqual([adjusted, official], [UNKNOWN, { now: 0.4, before: 0.35 }]);
  assert.match(how, /^not sure: it speaks of adjusted EPS/);
});

test("two different adjusted figures leave it open, but one that names what it leaves out gives way", () => {
  const html = (second: string) => table(...QUARTER_AND_YEAR, "Adjusted diluted EPS|0.52|0.41|1.55|1.20", `${second}|0.50|0.40|1.50|1.10`);
  assert.equal(read(html("Core diluted EPS")).how, "not sure: several adjusted figures");
  assert.deepEqual(read(html("Adjusted diluted EPS excluding currency")).adjusted, { now: 0.52, before: 0.41 });
});

test("a table of another quarter gives nothing for this one", () => {
  const { adjusted, how } = read(table("|2:Three Months Ended June 30,", "|2026|2025", "Adjusted diluted EPS|0.52|0.41"));
  assert.deepEqual([adjusted, /^not sure/.test(how)], [UNKNOWN, true]);
});

test("cells that cover rows or columns move the others over, and a table in a cell counts by itself", () => {
  const [inner, outer] = readTables(`<p>Before&nbsp;it</p><table><tr><td rowspan="2">A</td><td colspan=2>B</td></tr><tr><td>C<table><tr><td>in</td></tr></table></td><td>D</td></tr><tr><td>E</td></tr></table>`);
  assert.deepEqual(inner!.rows[0]!.map((c) => c.text), ["in"]);
  assert.equal(outer!.before.trim(), "Before it");
  assert.deepEqual(outer!.rows.map((r) => r.map((c) => `${c.text}${c.from}-${c.to}`)), [["A0-1", "B1-3"], ["C1-2", "D2-3"], ["E0-1"]]);
});

test("the basis can stand in the corner of the headings, and one row can name more than EPS", () => {
  const key = table("GAAP results|2:Three Months Ended September 30,", "|2026|2025", "Diluted EPS|0.52|0.57", "Adjusted non-GAAP results|2:Three Months Ended September 30,", "|2026|2025", "Diluted EPS|0.95|0.97");
  const items = table("|2:Three Months Ended September 30, 2026|2:Three Months Ended September 30, 2025", "($ in millions)|EBITDA|EPS (Diluted)|EBITDA|EPS (Diluted)",
    "EBITDA and EPS|795|0.52|819|0.57", "Adjusted EBITDA and EPS|883|0.95|909|0.97");
  for (const html of [key, items]) assert.deepEqual(read(html, { now: 0.52, before: 0.57 }).adjusted, { now: 0.95, before: 0.97 });
});

test("a row that says itself that it's adjusted goes before one that only stands below such a line", () => {
  const html = table("Non-GAAP results|2:Three Months Ended September 30,", "|2026|2025", "Diluted EPS|0.40|0.35", "Non-GAAP diluted EPS|0.52|0.41");
  assert.deepEqual(read(html, { now: 0.4, before: 0.35 }).adjusted, { now: 0.52, before: 0.41 });
});

test("what's missing is said: a check, a side, or a row for what the text speaks of", () => {
  const heads = ["|2:Three Months Ended September 30,", "|2026|2025"];
  assert.equal(read(table(...heads, "Adjusted diluted EPS|0.52|")).how, "Unchecked: One side only: Adjusted diluted EPS");
  const official = table(...heads, "Diluted EPS|0.40|0.35");
  assert.match(read(`<p>Adjusted diluted earnings per share were&nbsp;$0.52.</p>${official}`).how, /^not sure: it speaks of adjusted EPS/);
  assert.equal(read(`<p>Adjusted EBITDA was $5 million. Earnings per share were $0.40.</p>${official}`).how, "no adjusted EPS in its tables");
});

test("a line above doesn't make official figures adjusted", () => {
  const heads = ["|2:Three Months Ended September 30,", "|2026|2025"], eps = "Diluted earnings per share|0.40|0.35", official = { now: 0.4, before: 0.35 };
  const statement = table(...heads, eps);
  const tables = [
    table("Core Example, Inc.|2:Three Months Ended September 30,", "|2026|2025", eps), table("3:Core Example, Inc.", ...heads, eps),
    statement + table(...heads, "Adjusted EBITDA", "Net income|1.50|1.20", eps), statement + table(...heads, "Adjusted results", "Net income|1.50|1.20", "", eps),
  ];
  for (const html of tables) {
    const found = read(html, official);
    assert.deepEqual([found.adjusted, found.official], [UNKNOWN, official], html);
  }
  // Without SEC's figure the name alone still doesn't do it.
  for (const html of tables.slice(0, 3)) assert.deepEqual(read(html).adjusted, UNKNOWN, html);
});

test("a heading alone in its row holds for columns it should have covered", () => {
  const { adjusted } = read(table("|2:For the Three Months Ended September 30,|&nbsp;|&nbsp;", "|&nbsp;|2026|&nbsp;|2025", "Adjusted diluted EPS|$|0.52|$|0.41"));
  assert.deepEqual(adjusted, { now: 0.52, before: 0.41 });
});

test("without an official figure, the right number of the fiscal quarter is enough, but it's unchecked", () => {
  const html = table("|Q4 FY26|Q4 FY25", "Non-GAAP diluted EPS|2.91|2.08"), expected = { end: "2026-06-30", official: UNKNOWN };
  assert.equal(releaseEps(html, { ...expected, number: 4 }).how, "Unchecked: Non-GAAP diluted EPS");
  assert.match(releaseEps(html, { ...expected, number: 3 }).how, /^not sure: no date/);
});

test("the quarter before isn't taken for having the official figure by chance", () => {
  const html = table("|Q1 2025|Q4 2024|Q1 2024", "Diluted loss per share|(0.14)|(0.24)|(0.37)", "Adjusted diluted EPS|(0.10)|0.12|(0.26)");
  // The figure of the quarter asked for is with a sold business, and the release's is without it.
  const one = (now: number, number: number) => releaseEps(html, { end: "2025-03-31", official: { now, before: -0.4 }, number });
  assert.deepEqual([one(-0.24, 1).adjusted, one(-0.24, 1).how], [UNKNOWN, "not sure: its official EPS is not the one in SEC data"]);
  assert.deepEqual(one(-0.14, 1).adjusted, { now: -0.1, before: -0.26 });
});

test("a fourth quarter that was only worked out can differ from the release's", () => {
  const html = table("|2:Three Months Ended September 30,", "|2026|2025", "Diluted EPS|2.40|1.70", "Adjusted diluted EPS|4.15|3.26"), expected = { end: END, official: { now: 2.5, before: 1.72 } };
  assert.match(releaseEps(html, expected).how, /^not sure: its official EPS/);
  const { adjusted, how } = releaseEps(html, { ...expected, derived: true });
  assert.deepEqual([adjusted, how], [{ now: 4.15, before: 3.26 }, "Unchecked: Adjusted diluted EPS"]);
});

test("a release without tables is read where both official figures show the places", () => {
  const text = (adjusted: string) => `<div>Diluted shares 39.3 47.5 (17) 41.0 48.1 (15) Earnings per diluted common share (EPS) $ 3.82 $ 3.96 (4) $ 11.54 $ 9.65 20
    Adjusted earnings per diluted common share(1) ${adjusted} Adjusted PPNR(1) $ 531 $ 498 7</div>`;
  const known = { now: 3.82, before: 3.96 }, row = "$ 3.84 $&nbsp;4.02 (4) $ 11.60 $ 9.96 16";
  const found = read(text(row), known);
  assert.deepEqual(found.adjusted, { now: 3.84, before: 4.02 });
  assert.match(found.how, /^In the text: Adjusted earnings per diluted common share/);
  // Not with only one official figure, nor when the rows don't have as many figures.
  for (const html of [read(text(row), { now: 3.82, before: null }), read(text("$ 3.84 and more"), known)]) assert.match(html.how, /^not sure: it speaks of/);
});

test("without tables, a pair is taken only where nothing else could be meant", () => {
  const none = (text: string, known = { now: 3.82, before: 3.96 }) => assert.equal(read(`<div>${text}</div>`, known).adjusted.now, null, text);
  const official = "Earnings per diluted share 3.82 3.96 11.54 9.65";
  // A row of whole numbers isn't part of the next row's label.
  none(`${official} Adjusted net income $ 531 $ 498 7 $ 1,500 $ 1,400 7 Earnings per share from continuing operations 3.80 3.90 (3) 11.50 9.60 20`);
  // The quarter before has the same official figure as the year before.
  none("Earnings per diluted share 3.82 3.96 3.96 Adjusted earnings per diluted share 3.84 3.99 4.02 end");
  none("Diluted earnings per share $ 1.00 $ 0.80 $ 0.75 $ 0.70 $ 0.80 Adjusted diluted earnings per share $ 1.20 $ 0.95 $ 0.85 $ 0.75 $ 0.90", { now: 1, before: 0.8 });
  const loss = read("<div>Loss per diluted share $ ( 0.05 ) $ ( 0.12 ) Adjusted loss per diluted share $ ( 0.02 ) $ ( 0.09 ) end</div>", { now: -0.05, before: -0.12 });
  assert.deepEqual(loss.adjusted, { now: -0.02, before: -0.09 });
});

test("cells a browser hides take no columns", () => {
  const hidden = `<td colspan="3" style="display:none"></td>`;
  const html = `<table><tr><td></td>${hidden}<td colspan="2">Three Months Ended March 31,</td></tr><tr><td></td><td>2026</td><td>2025</td></tr>
    <tr><td>Diluted EPS</td><td>0.12</td><td>0.06</td></tr><tr><td>Adjusted diluted EPS</td>${hidden}<td>0.14</td><td>0.07</td></tr></table>`;
  assert.deepEqual(readTables(html)[0]!.rows[0]!.map((c) => [c.from, c.to]), [[0, 1], [1, 3]]);
  assert.deepEqual(releaseEps(html, { end: "2026-03-31", official: { now: 0.12, before: 0.06 } }).adjusted, { now: 0.14, before: 0.07 });
});

test("a line above says what net income below it holds, and doesn't end the headings", () => {
  const heads = ["|2:Three Months Ended September 30,", "|2026|2025"];
  const lines = table(...heads, "Net income|9,637|6,081", "3:Diluted Earnings Per Share As Reported", "Net income|0.26|0.17", "3:Adjusted Diluted Earnings Per Share", "Net income|0.35|0.30");
  assert.deepEqual(read(lines, { now: 0.26, before: 0.17 }).adjusted, { now: 0.35, before: 0.3 });
  // A title that names both sums and figures per share leaves sums what they are.
  const title = table("3:Reconciliation of Adjusted Net Income and Adjusted Earnings per Share", ...heads, "Adjusted net income|1,083.9|966.1", "3:Adjusted Earnings per Share", "Basic|3.03|2.69", "Diluted|3.02|2.68");
  assert.deepEqual(read(title, { now: 2.89, before: 2.49 }).adjusted, { now: 3.02, before: 2.68 });
});

test("net income under \"Per share\" is earnings per share, and a sum beside it isn't", () => {
  const html = table("|2:Three months ended|2:Three months ended", "|2:September 30, 2026|2:September 30, 2025", "||Per||Per", "|Amount|Diluted Share|Amount|Diluted Share",
    "Net income attributable to the company|308.68|5.22|372.95|5.86", "Impairment|1.00|0.02|2.00|0.04", "Adjusted net income attributable to the company|308.68|5.24|362.29|5.69");
  const found = read(html, { now: 5.22, before: 5.86 });
  assert.deepEqual([found.adjusted, found.official], [{ now: 5.24, before: 5.69 }, { now: 5.22, before: 5.86 }]);
});

test("a heading that names the units doesn't make a sum earnings per share", () => {
  const html = table("|2:Three Months Ended September 30, (in millions, except per share data)", "|2026|2025", "Adjusted net income|53.12|49.85", "Diluted EPS|0.52|0.57");
  assert.equal(read(html, { now: 0.52, before: 0.57 }).adjusted.now, null);
});

test("the year before may stand only in a row that says less", () => {
  const html = table("Quarter ended September 30, 2026|Reported|Adjusted", "Diluted EPS|0.66|1.08") + table("|2:Three Months Ended September 30,", "|2026|2025", "Adjusted EPS|1.08|0.41");
  assert.deepEqual(read(html, { now: 0.66, before: -0.28 }).adjusted, { now: 1.08, before: 0.41 });
});

test("figures before tax, before provisions, or at other exchange rates aren't adjusted EPS", () => {
  const heads = ["|2:Three Months Ended September 30,", "|2026|2025"], known = { now: 0.32, before: 0.1 };
  const tax = table(...heads, "Net income per share before non-GAAP tax adjustments - diluted|1.01|0.69", "Net income per share after non-GAAP tax adjustments - diluted|0.81|0.55");
  const ptpp = table(...heads, "Core earnings PTPP diluted earnings per share|1.01|0.69", "Core diluted earnings per share|0.81|0.55");
  const rates = table(...heads, "Adjusted diluted EPS|0.81|0.55") + table("4:Schedules - Currency Neutral Results", ...heads.map((row) => `${row}|`), "Adjusted diluted EPS|0.83|0.55|");
  for (const html of [tax, ptpp, rates]) assert.deepEqual(read(html, known).adjusted, { now: 0.81, before: 0.55 });
});

test("a title about non-GAAP measures doesn't make an \"as reported\" row adjusted", () => {
  const html = table("3:NON-GAAP FINANCIAL MEASURES", "|2:Three Months Ended September 30,", "|2026|2025", "Diluted earnings per share, as reported|3.04|2.67", "Adjusted diluted earnings per share|3.02|2.47");
  const found = read(html, { now: 3.04, before: 2.67 });
  assert.deepEqual([found.adjusted, found.official], [{ now: 3.02, before: 2.47 }, { now: 3.04, before: 2.67 }]);
});

test("distributable earnings are named, and not taken", () => {
  const html = `<p>Distributable Earnings of $1.2 billion, or $0.34 per share</p>${table("|2:Three Months Ended September 30,", "|2026|2025", "Diluted EPS|0.40|0.35")}`;
  assert.equal(read(html).how, "no adjusted EPS in its tables (distributable earnings only)");
});

test("a long title over the table still says which day its columns are of", () => {
  const html = table("5:The Company and Subsidiaries, Condensed Consolidated Statement of Earnings, Third Quarter Ended September 30, 2026 and 2025", "|2026|2025||",
    "Diluted earnings per share|0.53|0.94||", "Diluted earnings per share, excluding specified items|1.42|1.30||");
  assert.deepEqual(read(html).adjusted, { now: 1.42, before: 1.3 });
});

test("a line or the units among the figures doesn't end the headings over the columns", () => {
  const { adjusted, official } = read(table(...QUARTER_AND_YEAR, "Consolidated|4:(Unaudited)", "|4:($ thousands, except per share data)", "Diluted Earnings Per Share",
    "Amounts on GAAP basis|2.30|1.72|1.64|2.96", "Restructuring charges, after-tax|0.32|(0.26)|3.67|0.36", "Non-GAAP amounts(7)|$ 2.62|$ 1.46|$ 5.31|$ 3.32"));
  assert.deepEqual([adjusted, official.now], [{ now: 2.62, before: 1.46 }, null]);
  assert.deepEqual(read(table(...QUARTER_AND_YEAR, "Diluted EPS|3.22|2.69|10.42|8.51", "5:NON-GAAP", "Adjusted earnings per share|3.52|3.03|12.00|10.24")).adjusted, { now: 3.52, before: 3.03 });
  // One about a forecast does.
  assert.equal(read(table(...QUARTER_AND_YEAR, "Net income|10|9|30|28", "5:Outlook for the full year 2026", "Adjusted diluted EPS|2.62|1.46|5.31|3.32")).adjusted.now, null);
});

test("\"as reported\" below a line about adjusted earnings is the official figure", () => {
  const { adjusted, official } = read(table("|2:Three Months Ended September 30,", "|2026|2025", "Adjusted Diluted Earnings Per Share (EPS)",
    "As reported (GAAP)|1.39|0.65", "Restructuring|0.16|0.20", "As adjusted (Non-GAAP)|1.55|0.85"));
  assert.deepEqual([adjusted, official], [{ now: 1.55, before: 0.85 }, { now: 1.39, before: 0.65 }]);
});

test("of a company's parts and what they come to, only the last counts; the period can stand in the corner", () => {
  const quarter = (year: number, ...rows: string[]) => table("5:Preliminary", `Three Months Ended September 30, ${year}|Power|Wind|Other|The Company`, "Net income|1,620|1,491|1,664|4,775", ...rows);
  const now = quarter(2026, "Earnings per share, assuming dilution|0.77|0.71|0.80|2.28", "Adjusted earnings per share|0.77|0.59|(0.12)|1.24");
  const { adjusted, official } = read(now + quarter(2025, "Earnings per share, assuming dilution|0.71|0.62|(0.15)|1.18", "Adjusted earnings per share|0.71|0.53|(0.11)|1.13"));
  assert.deepEqual([adjusted, official], [{ now: 1.24, before: 1.13 }, { now: 2.28, before: 1.18 }]);
  // Columns that don't add up leave it open.
  assert.equal(read(quarter(2026, "Adjusted earnings per share|0.77|0.59|0.12|1.24")).adjusted.now, null);
});

const readYear = (html: string, end = "2025-12-31", now: number | null = null) => releaseEps(html, { end, official: { now, before: null }, months: 12, number: 4 }).adjusted;

test("\"FY26\" alone over a column is the whole year, but not where something says it's a part of it", () => {
  const rows = ["Net income per share, diluted|0.05|0.10|0.19|0.98", "Adjusted diluted earnings per share|0.30|0.36|1.09|1.49"];
  assert.deepEqual(readYear(table("|Q4 FY26|Q4 FY25|FY26|FY25", "Group|4:(US$ millions, except per share data)", ...rows), "2026-03-31", 0.19), { now: 1.09, before: 1.49 });
  assert.deepEqual(readYear(table("|Q4 FY26|Q4 FY25|FY26|FY25", ...rows), "2026-03-31", 0.19), { now: 1.09, before: 1.49 });
  assert.deepEqual(readYear(table("Non-GAAP", "|FY26|FY25|Y/Y", "Diluted earnings per share|$4.77|$2.99|60%") + table("|FY26|FY25", "Diluted EPS|4.90|2.94"), "2026-01-25", 4.9), { now: 4.77, before: 2.99 });
  assert.equal(readYear(table("Nine months|FY26|FY25", ...rows.map((r) => r.split("|").slice(0, 3).join("|"))), "2026-03-31", 0.05).now, null);
});

const YEAR_TOO = ["|2:Three Months Ended December 31,|2:Year Ended December 31,", "|2025|2024|2025|2024"];

test("a row of small whole numbers isn't a heading, whatever its label says", () => {
  assert.deepEqual(readYear(table(...YEAR_TOO.map((row) => `|${row}`), "|Net income|1,235|618|3,058|1,165", "(m)|Tax impact of Non-GAAP adjustments|40|5|(133)|(219)",
    "|Non-GAAP net income per diluted common share|24.74|15.83|99.83|45.77")), { now: 99.83, before: 45.77 });
});

test("a table that a page's end cuts in two keeps its headings", () => {
  const first = table(...YEAR_TOO, "Net income|17,321|50,870|72,552|196,071", "Diluted earnings per share|0.75|2.15|3.12|8.30");
  const rest = "Adjusted diluted earnings per share|0.97|2.16|3.34|8.33", both = { now: 3.34, before: 8.33 };
  assert.deepEqual(readYear(`${first}<p>10</p><p>Exhibit 99.1</p>${table(rest)}`), both);
  // Or it begins again with a row of the one before.
  assert.deepEqual(readYear(`${first}<p>Adjusted net income and adjusted earnings per share</p>${table("Net income|17,321|50,870|72,552|196,071", rest)}`), both);
  // Neither of these goes on with it: other words between, other columns, headings of its own.
  assert.equal(readYear(`${first}<p>Figures of a business since sold</p>${table(rest)}`).now, null);
  assert.equal(readYear(first + table("Adjusted diluted earnings per share||0.97|2.16|3.34|8.33")).now, null);
  assert.equal(readYear(first + table("|2023|2022|2021|2020", rest)).now, null);
});

test("a quarter's number with \"YTD\" is the year up to it", () => {
  const html = table("|Q3’26|Q2’26|Q3’25|Q3’26 YTD|Q3’25 YTD", "Net income per share, diluted|0.10|0.09|0.08|0.27|0.21", "Adjusted earnings per share, diluted|0.15|0.12|0.11|0.38|0.30");
  const months = (n: number, now: number) => releaseEps(html, { end: END, official: { now, before: null }, months: n, number: 3 }).adjusted;
  assert.deepEqual([months(9, 0.27), read(html, { now: 0.1, before: null }).adjusted], [{ now: 0.38, before: 0.3 }, { now: 0.15, before: 0.11 }]);
});

test("a footnote's number right behind the year is no part of it, and each year may have a table of its own", () => {
  const year = (heading: string, ...eps: string[]) => table(`|3:Three Months Ended ${heading}`, "Diluted earnings per share:", `Reported EPS|||$${eps[0]}`, `Adjusted EPS|||$${eps[1]}`);
  const html = year("October 31, 20261", "0.62", "0.65") + year("October 31, 20251", "0.77", "0.62");
  assert.deepEqual(releaseEps(html, { end: "2026-10-31", official: { now: 0.62, before: 0.77 }, number: 3 }).adjusted, { now: 0.65, before: 0.62 });
});

test("over columns with only the year, what stands closest before the table says for which months they are", () => {
  const columns = ["|2:Fiscal 2024|2:Fiscal 2023", "|As Reported (GAAP)|Adjusted (non-GAAP)|As Reported (GAAP)|Adjusted (non-GAAP)"];
  const html = `<p>Narrows Full-Year Earnings Outlook. Today reported the following results for the third quarter ended February 29 (adjusted for the applicable fiscal year):</p>${table(...columns, "Diluted EPS|$3.51|$3.86|$3.05|$3.41")}
    <p>Last year's fourth quarter had a gain. For the full fiscal year, it reported the following results:</p>${table(...columns, "Diluted EPS|$17.21|$17.80|$15.48|$14.96")}`;
  // The year before a leap day has none.
  assert.deepEqual(releaseEps(html, { end: "2024-02-29", official: { now: 3.51, before: 3.05 }, number: 3 }).adjusted, { now: 3.86, before: 3.41 });
  assert.deepEqual(releaseEps(html, { end: "2024-05-31", official: { now: 17.21, before: 15.48 }, months: 12, number: 4 }).adjusted, { now: 17.8, before: 14.96 });
});

test("a day named before the table isn't joined to a fiscal year over the columns", () => {
  const html = (sentence: string) => `<p>${sentence}</p>${table("|2:Fiscal 2026|2:Fiscal 2025", "|As Reported (GAAP)|Adjusted (non-GAAP)|As Reported (GAAP)|Adjusted (non-GAAP)", "Diluted EPS|$4.04|$4.82|$3.03|$4.05")}`;
  // The quarter of fiscal 2026 ended in 2025.
  const expected = { end: "2025-11-30", official: { now: 4.04, before: 3.03 }, number: 2 };
  for (const derived of [false, true]) for (const sentence of ["Results for the second quarter ended November 30:", "Results for the quarter ended November 30:"]) {
    assert.deepEqual(releaseEps(html(sentence), { ...expected, derived }).adjusted, { now: 4.82, before: 4.05 });
  }
});

test("a reading that is a year off is refused, also where older official figures may have been restated", () => {
  const html = table("|2:Three Months Ended November 30,", "|2025|2024", "Diluted EPS|3.03|2.10", "Adjusted diluted EPS|4.05|3.20");
  const read = (now: number) => releaseEps(html, { end: "2025-11-30", official: { now, before: 3.03 }, derived: true, number: 2 }).adjusted.now;
  assert.deepEqual([read(4.04), read(3.03)], [null, 4.05]);
});

test("\"1st Qtr.\" over a day is a quarter", () => {
  const html = table("|1st Qtr.|4th Qtr.|1st Qtr.", "|December 3, 2026|September 3, 2026|November 27, 2025", "GAAP diluted earnings per share|41.19|32.87|4.60", "Non-GAAP diluted earnings per share|39.93|33.34|4.77");
  assert.deepEqual(releaseEps(html, { end: "2026-12-03", official: { now: 41.19, before: 4.6 }, number: 1 }).adjusted, { now: 39.93, before: 4.77 });
});

test("a year's fourth quarter named only before the table goes with those that name it over the columns", () => {
  const both = (year: string, ...figures: string[]) => `<p>Fourth Quarter Fiscal ${year}</p>${table("|Diluted Earnings Per Share", `GAAP measure|${figures[0]}`, `Non-GAAP measure|${figures[1]}`)}`;
  const html = `<p>Results for the quarter ended May 31:</p>${table("|2:Fiscal 2026|2:Fiscal 2025", "|As Reported (GAAP)|Adjusted (non-GAAP)|As Reported (GAAP)|Adjusted (non-GAAP)", "Diluted EPS|$6.60|$6.31|$6.88|$6.07")}${both("2025", "$6.88", "$6.07")}`;
  assert.deepEqual(releaseEps(html, { end: "2026-05-31", official: { now: 6.6, before: 6.88 }, number: 4 }).adjusted, { now: 6.31, before: 6.07 });
});

test("\"First Three Quarters\" is no quarter", () => {
  const html = table("|2:Third Quarter|2:First Three Quarters", "|2026|2025|2026|2025", "Diluted EPS|1.74|2.59|6.34|8.29", "Adjusted diluted EPS|1.84|2.60|6.50|8.30");
  const read = (now: number, months?: number) => releaseEps(html, { end: "2026-11-01", official: { now, before: null }, number: 3, months }).adjusted;
  assert.deepEqual([read(1.74), read(6.34, 9)], [{ now: 1.84, before: 2.6 }, { now: 6.5, before: 8.3 }]);
});

test("a table of percentage changes holds no earnings per share", () => {
  const html = table("|2:Three Months Ended September 30,", "|2026|2025", "Adjusted earnings per diluted share|2.43|2.49")
    + `<p>for the three months ended September 30, 2026</p>${table("4:(SELECTED PERCENTAGE CHANGES, UNAUDITED)", "|Including Currency Changes|Excluding Currency Changes", "Adjusted earnings per diluted share|(2.4)|(1.2)")}`;
  assert.deepEqual(releaseEps(html, { end: "2026-09-30", official: { now: null, before: null }, number: 3 }).adjusted, { now: 2.43, before: 2.49 });
  // A heading alone in its row over the last column is only about that one.
  const column = table("|||Percent Change", "|Three Months Ended September 30, 2026|Three Months Ended September 30, 2025|", "Adjusted diluted EPS|$2.40|$1.80|33%");
  const read = releaseEps(column, { end: "2026-09-30", official: { now: null, before: null }, number: 3 });
  assert.deepEqual([read.adjusted, read.how.startsWith("In the text")], [{ now: 2.4, before: 1.8 }, false]);
});

test("beside columns of earnings per share, one of sums isn't read, though its row names both", () => {
  const html = table("|4:Three Months Ended September 30,", "|2:2026|2:2025", "|EPS Impact|$ in Millions (Net of Tax)|EPS Impact|$ in Millions (Net of Tax)",
    "Amortization|0.22|22.7|0.21|22.0", "Adjusted Diluted EPS|0.54|55.2|1.09|113.3");
  assert.deepEqual(read(html).adjusted, { now: 0.54, before: 1.09 });
  // Only the sums have a date over them here, so nothing is left to read.
  const dated = table("|4:Third Quarter Ended", "(Millions)|September 30, 2026|Diluted EPS|September 30, 2025|Diluted EPS", "Adjusted net income and adjusted EPS|38.8|1.83|27.3|1.31");
  assert.deepEqual(read(dated).adjusted, UNKNOWN);
  // The unit of a whole table isn't such a column.
  for (const unit of ["(in millions, except per share data)", "(in millions, per share amounts in dollars)", "(dollars in thousands, excluding per share data)"]) {
    const html = table(`|${unit}|2:Quarter Ended`, "||Oct. 4, 2026|Sep. 28, 2025", "Diluted earnings per share, excluding special items||1.53|1.55");
    assert.deepEqual(read(html).adjusted, { now: 1.53, before: 1.55 }, unit);
  }
});

test("the number of shares used, and equity, aren't earnings per share", () => {
  const { adjusted } = read(table(...QUARTER_AND_YEAR, "Adjusted earnings per share|1.75|2.04|5.38|6.65", "Diluted shares used in computing adjusted earnings per share|533.6|541.8|534.2|553.0"));
  assert.deepEqual(adjusted, { now: 1.75, before: 2.04 });
  assert.deepEqual(read(table(...QUARTER_AND_YEAR, "Net Income Per Common Share Adjusted Stockholders\u2019 Equity|12,211.7|12,753.3|1.0|1.0")).adjusted, UNKNOWN);
});

test("without tables, a range the company hopes for isn't what it earned", () => {
  const text = (eps: string) => `<p>Diluted earnings per share $0.19 $1.11 $0.77 $1.30 Adjusted earnings per share ${eps} Revenue</p>`, known = { now: 0.19, before: 1.11 };
  assert.deepEqual(read(text("$5.25 - $5.75 $4.50 - $4.85"), known).adjusted, UNKNOWN);
  assert.deepEqual(read(text("$1.25 $1.75 $3.50 $3.85"), known).adjusted, { now: 1.25, before: 1.75 });
});

test("in a text the official row beside it tells what the adjusted one is of", () => {
  const known = { now: 0.18, before: 0.26 }, quarter = "Diluted earnings per share $0.18 $0.26 Adjusted diluted earnings per share $0.38 $0.34";
  const year = "Year ended Diluted earnings per share $0.67 $0.79 Adjusted diluted earnings per share $1.25 $1.07";
  assert.deepEqual(read(`<p>${quarter} ${year} Revenue</p>`, known).adjusted, { now: 0.38, before: 0.34 });
  assert.deepEqual(read(`<p>Diluted earnings per share $0.18 $0.26 ${year} Revenue</p>`, known).adjusted, UNKNOWN);
  // Low and high of the outlook, with the figures of the quarter right before it.
  assert.deepEqual(read("<p>Diluted earnings per share $0.18 $0.26 2026 Guidance Low High Core EPS $5.90 $6.20 Revenue</p>", known).adjusted, UNKNOWN);
});

test("the bracket of a loss can stand in the cell before the figure", () => {
  const { adjusted } = read(table("|3:Three Months Ended September 30, 2026|3:Three Months Ended September 30, 2025", "Non-GAAP net loss per share - basic and diluted|($|1.07|)|($|1.11|)"));
  assert.deepEqual(adjusted, { now: -1.07, before: -1.11 });
});

test("the figure for the calculation of adjusted net income is the official one", () => {
  const { adjusted, official } = read(table(...QUARTER_AND_YEAR, "Net income and diluted earnings per share for Adjusted net income calculation|5.66|1.18|6.00|2.00", "Adjusted net income and adjusted earnings per share|1.78|1.46|3.10|2.90"));
  assert.deepEqual([adjusted, official], [{ now: 1.78, before: 1.46 }, { now: 5.66, before: 1.18 }]);
  assert.deepEqual(read(table(...QUARTER_AND_YEAR, "Net income for diluted earnings per share calculation|115.6|123.0|233.7|260.1")).official, UNKNOWN);
});

test("a figure over 20 dollars and over 20 times the official one is left open, and so is a loss without its sign", () => {
  const one = (label: string, ...eps: string[]) => read(table(...QUARTER_AND_YEAR, "Net income (loss) per share - diluted|1.00|0.90|3.00|2.00", `${label}|${eps.join("|")}|1.00|1.00`), { now: 1, before: 0.9 });
  assert.match(one("Adjusted net income per share", "20.50", "18.00").how, /^not sure: its adjusted figure is many times/);
  assert.equal(one("Adjusted net income per share", "19.50", "18.00").adjusted.now, 19.5);
  assert.equal(one("Adjusted net loss per share", "0.05", "0.07").how, "not sure: a loss without its sign");
  // The year before shows that losses have one here.
  assert.deepEqual(one("Adjusted net loss per share", "0.05", "(0.07)").adjusted, { now: 0.05, before: -0.07 });
});

test("in a text a row's name begins after the headings and the empty rows before it", () => {
  const known = { now: 0.34, before: -0.15 }, of = (basis: string, ...eps: string[]) => `${basis} EPS - Fully Diluted from Net Income (Loss) ${eps.join(" ")}`;
  const quarter = `Q2 2026 Q1 2026 Q/Q % Change Q2 2025 Y/Y % Change ${of("Reported", "$0.34 $0.48 (29.2) % $(0.15) n/a")} Restructuring 0.26 0.12 0.63 Dilutive Shares (2) — — n/a — n/a ${of("Adjusted", "$0.60 $0.60 — $0.48 25.0 %")} Storage 1.10 1.05 Service 0.70 0.66 Other 0.20 0.10`;
  const year = `YTD 2026 YTD 2025 % Change ${of("Reported", "$0.82 $(0.10) n/a")} Restructuring 0.38 1.02 ${of("Adjusted", "$1.20 $0.92 30.4 %")}`;
  assert.deepEqual(read(`<p>${quarter} ${year} Revenue</p>`, known).adjusted, { now: 0.6, before: 0.48 });
  assert.deepEqual(read(`<p>Diluted earnings per share $0.34 $(0.15) ${year} Revenue</p>`, known).adjusted, UNKNOWN);
  const items = "Reconciliation of Non-GAAP net income per share Net loss per share attributable to common shareholders, diluted $ (0.05) $ (0.21) Stock-based compensation 0.31 0.39 Acquisition-related expenses — — Non-GAAP net income per share $ 0.26 $ 0.18";
  assert.deepEqual(read(`<p>${items} Revenue</p>`, { now: -0.05, before: -0.21 }).adjusted, { now: 0.26, before: 0.18 });
});
