import assert from "node:assert/strict";
import { test } from "node:test";
import { againLines, againSummary, compared, givenAgain, linesOf, summary } from "../scripts/release-quarters-share.ts";
import { readTables } from "../src/shared/html-tables.ts";
import { figuresIn, type YearBefore } from "../src/shared/release-figures.ts";
import { fullTables, statementsOf } from "../src/shared/release-statement.ts";
import type { Period } from "../src/shared/types.ts";

const table = (rows: (string | [text: string, span: number])[][]) =>
  `<table>${rows.map((row) => `<tr>${row.map((c) => (typeof c === "string" ? `<td>${c}</td>` : `<td colspan="${c[1]}">${c[0]}</td>`)).join("")}</tr>`).join("")}</table>`;
/** A quarter and nine months, each beside the year before. */
const HEADS = [["", ["Three Months Ended September 30,", 2], ["Nine Months Ended September 30,", 2]], ["", "2026", "2025", "2026", "2025"]] as (string | [string, number])[][];
const statement = (rows: string[][], before = "Statements of Operations (in thousands, except per share amounts)") => readTables(`<p>${before}</p>${table([...HEADS, ...rows])}`);
const known: YearBefore = { end: "2026-09-30", figures: { sales: 725_106_000, profit: -61_014_000, eps: -0.27 } };
const ROWS = [
  ["Revenue1", "$ 847,228", "$ 725,106", "$ 2,447,768", "$ 1,793,641"], ["Cost of revenue", "450,975", "352,827", "1", "2"],
  ["Net income (loss)", "126,956", "(61,014)", "292,347", "83,260"], ["Earnings (loss) per share:"], ["Basic", "0.40", "(0.27)", "0.87", "0.22"], ["Diluted", "0.39", "(0.27)", "0.86", "0.22"],
];

test("sales, profit and EPS come from the rows with the known figure of the year before", () => {
  const { why, steps, ...found } = figuresIn(statement(ROWS), known);
  assert.deepEqual([found, why, steps], [{ end: "2026-09-30", sales: 847_228_000, profit: 126_956_000, eps: 0.39 }, {}, { sales: 1000, profit: 1000, eps: 0.01 }]);
  // The same after they were kept.
  assert.deepEqual(figuresIn(fullTables(statementsOf(`<p>(in thousands)</p>${table([...HEADS, ...ROWS])}`)), known).sales, 847_228_000);
});

test("without that figure, or in another unit or period, there is none", () => {
  const none = (rows: string[][], more: Partial<YearBefore> = {}, before?: string) => figuresIn(statement(rows, before), { ...known, ...more }).sales;
  assert.equal(none([["Revenue", "847,228", "725,900", "1", "2"]]), null, "given anew since");
  assert.equal(none(ROWS, {}, "(in millions)"), null);
  assert.equal(none(ROWS, { end: "2026-06-30" }), null);
  assert.equal(none([["Revenue", "1", "2", "847,228", "725,106"]]), null, "nine months");
  assert.equal(none(ROWS, { figures: { ...known.figures, sales: null } }), null);
  assert.equal(figuresIn(statement([["Cost of sales", "847,228", "725,106", "1", "2"]]), known).why.sales, "no row");
});

test("of two units the first is of the dollars", () => {
  const apple = "(In millions, except number of shares, which are reflected in thousands, and per-share amounts)";
  const { sales, steps } = figuresIn(statement([["Total net sales", "$ 847,228", "$ 725,106", "1", "2"]], apple), { ...known, figures: { ...known.figures, sales: 725_106_000_000 } });
  assert.deepEqual([sales, steps.sales], [847_228_000_000, 1e6]);
});

test("rows that disagree give nothing, and a rounded one gives way to the exact", () => {
  assert.equal(figuresIn(statement([...ROWS, ["Total sales", "850,000", "725,106", "1", "2"]]), known).why.sales, "several");
  const highlights = statement([["Revenue", "$847.2", "$725.1", "$2,447.8", "$1,793.6"]], "($ in millions)");
  assert.equal(figuresIn(highlights, known).sales, 847_200_000);
  assert.equal(figuresIn([...highlights, ...statement(ROWS)], known).sales, 847_228_000);
  assert.equal(figuresIn([...statement([["Revenue", "$847.9", "$725.1", "1.0", "2.0"]], "($ in millions)"), ...statement(ROWS)], known).why.sales, "several");
});

test("what the company calls adjusted isn't taken, nor is a change", () => {
  const adjusted = figuresIn(statement([["Adjusted diluted EPS", "0.45", "(0.27)", "1.19", "0.80"], ["Adjusted net income (loss)", "130,000", "(61,014)", "1", "2"]]), known);
  assert.deepEqual([adjusted.eps, adjusted.profit], [null, null]);
  const change = readTables(`<p>(in thousands)</p>${table([["", "Q3 2026", "Q3 2025", "Change"], ["Net sales", "847,228", "725,106", "122,122"]])}`);
  assert.equal(figuresIn(change, known).sales, 847_228_000);
});

test("EPS from elsewhere in the release counts by the same rule", () => {
  const sales = statement([ROWS[0]!]), eps = (before: number, derived = false) => figuresIn(sales, { ...known, derived, official: { now: 0.39, before } }).eps;
  assert.deepEqual([eps(-0.27), eps(-0.28), eps(-0.28, true), eps(-0.3, true)], [0.39, null, 0.39, null]);
  assert.equal(figuresIn(statement(ROWS), { ...known, official: { now: 0.41, before: -0.27 } }).why.eps, "several");
});

test("a small figure of the year before proves nothing by itself", () => {
  const inMillions = (rows: string[][], figures: Partial<YearBefore["figures"]>, official?: YearBefore["official"]) => figuresIn(statement(rows, "(in millions)"), { end: known.end, figures: { sales: null, profit: null, eps: null, ...figures }, ...(official && { official }) });
  assert.equal(inMillions([["Profit from the sale of a plant", "9", "1", "1", "2"]], { profit: 1_200_000 }).profit, null);
  assert.equal(inMillions([["Net income", "90", "20", "1", "2"]], { profit: 20_100_000 }).profit, 90_000_000);
  assert.equal(inMillions([["Other income", "90", "20", "1", "2"]], { profit: 20_100_000 }).profit, null);
  const eps = [["Restructuring, per diluted share", "0.11", "0.02", "1.0", "2.0"]];
  assert.equal(inMillions(eps, { eps: 0.02 }).eps, null);
  // With the other reader's word for it; and if the two disagree there's none.
  assert.equal(inMillions([["Diluted", "0.05", "0.02", "1.0", "2.0"]], { eps: 0.02 }, { now: 0.05, before: 0.02 }).eps, 0.05);
  assert.equal(inMillions(eps, { eps: 0.02 }, { now: 0.05, before: 0.02 }).why.eps, "several");
});

test("a part that was all of last year's isn't taken for the total", () => {
  const sales = (rows: string[][]) => { const found = figuresIn(statement(rows, "(in thousands)"), { end: known.end, figures: { sales: 80_000_000, profit: null, eps: null } }); return found.sales ?? found.why.sales; };
  assert.equal(sales([["Product revenue", "100,000", "80,000", "1", "2"], ["Collaboration revenue", "20,000", "—", "1", "—"], ["Total", "120,000", "80,000", "1", "2"]]), "several");
  assert.equal(sales([["Product revenue", "100,000", "80,000", "1", "2"], ["Total revenue", "120,000", "80,000", "1", "2"]]), "several");
  assert.equal(sales([["Total", "120,000", "80,000", "1", "2"]]), "no row");
  assert.equal(sales([["Net sales", "120,000", "80,000", "1", "2"], ["Total", "120,000", "80,000", "1", "2"], ["Adjusted sales", "121,000", "80,000", "1", "2"]]), 120_000_000);
});

test("a table may begin with an empty column", () => {
  const moved = (row: (string | [string, number])[]): typeof row => ["", ...row];
  assert.equal(figuresIn(readTables(`<p>(in thousands)</p>${table([...HEADS, ...ROWS].map(moved))}`), known).sales, 847_228_000);
});

test("a total without a label speaks against a part that was all of last year's", () => {
  const rows = [["Consumer finance revenues", "$ 448,757", "$ 443,296", "1", "2"], ["Lease revenues", "229,593", "—", "1", "—"], ["", "678,350", "443,296", "1", "2"]];
  const before = { ...known, figures: { ...known.figures, sales: 443_296_000 } };
  assert.equal(figuresIn(statement(rows), before).why.sales, "several");
  assert.equal(figuresIn(statement(rows.slice(0, 2)), before).sales, 448_757_000);
});

test("profit is left out where others have a part of it that they didn't have a year before", () => {
  const before = { ...known, figures: { ...known.figures, profit: 111_111_000 } };
  const profit = (part: string[], label = "Net income") => figuresIn(statement([[label, "67,968", "111,111", "1", "2"], ["Less: net income attributable to noncontrolling interest", ...part]]), before).profit;
  assert.equal(profit(["76,949", "—", "85,107", "—"]), null);
  assert.equal(profit(["76,949", "N/A", "85,107", "N/A"], "Net income attributable to common units"), null);
  assert.equal(profit(["28,198", "1,903", "1", "2"], "Net income available to common stockholders"), 67_968_000, "it was so a year before");
  assert.equal(profit(["12", "—", "1", "2"]), 67_968_000, "next to nothing");
});

test("the share counts what is the same as in the filing, rounded, different or left out", () => {
  const quarter = (end: string, sales: number, eps: number) => ({ end, sales, eps, margin: null, epsDerived: false }) as unknown as Period;
  const over = (sales: number, eps: number) => ({ symbol: "A", ...compared(statement(ROWS), { end: "2026-09-30", official: { now: null, before: null } }, [quarter("2025-09-30", 725_106_000, -0.27), quarter("2026-09-30", sales, eps)]) });
  const all = [over(847_228_000, 0.39), over(847_228_400, 0.4), over(840_000_000, 0.39)];
  assert.deepEqual(all.map((c) => c.results), [{ sales: "the same", eps: "the same", profit: "nothing to compare" }, { sales: "rounded", eps: "differs", profit: "nothing to compare" }, { sales: "differs", eps: "the same", profit: "nothing to compare" }]);
  assert.match(summary(all), /^Newest quarter filed: 3 releases of 1 companies\n {2}sales: 3 compared; the same 1 \(33\.3%\), rounded 1 \(33\.3%\), differs 1/);
  assert.deepEqual(linesOf(all), ["symbol,quarter,figure,result,release,filing,why", "A,2026-09-30,sales,rounded,847228000,847228400,", "A,2026-09-30,eps,differs,0.39,0.4,", "A,2026-09-30,sales,differs,847228000,840000000,"]);
  const out = { ...all[0]!, release: { ...all[0]!.release, sales: null }, results: { ...all[0]!.results, sales: "left out" as const }, why: { sales: "no row" } };
  assert.equal(linesOf([out])[1], "A,2026-09-30,sales,left out,,847228000,no row");
});

test("a quarter's own release is held against the one a year later", () => {
  const said = (end: string, now: number | null, before: number | null, official: [number | null, number | null]) => ({ end, pair: { now, before }, official: { now: official[0], before: official[1] } });
  // Intuit's: the company has changed what it leaves out, and the official figure says that it's the same quarter.
  const again = givenAgain([said("2026-10-31", 2.91, 1.87, [2.59, 1.59]), said("2025-10-31", 3.34, 2.5, [1.59, 0.7]), said("2026-07-31", 3, 2.75, [1.4, 1.36]), said("2025-07-31", 2.75, 2, [1.35, 1])]);
  assert.deepEqual(again, [{ end: "2025-10-31", own: 3.34, later: 1.87, official: true }, { end: "2025-07-31", own: 2.75, later: 2.75, official: false }]);
  assert.equal(againSummary(again), "Adjusted EPS given again a year later: 2; the same 1, another 1 (official EPS the same in 1, another too in 0, not in both in 0)");
  assert.deepEqual(againLines("INTU", again), ["INTU,2025-10-31,adjusted,another a year later; official the same,3.34,1.87"]);
  assert.deepEqual(givenAgain([said("2026-10-31", 2.91, null, [2.59, 1.59]), said("2025-10-31", 3.34, 2.5, [1.59, 0.7])]), []);
});
