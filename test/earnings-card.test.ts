import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar, Financials, Period, ShownPeriod } from "../src/shared/types.ts";
import { awaited, barsAhead, marksOf, reported } from "../src/web/earnings-card.ts";
import { makeEarningsMarks } from "../src/web/earnings-marks.ts";
import { fakeChart } from "./fake-chart.ts";

const quarter = (end: string, announced: string | null, more: Partial<ShownPeriod> = {}) =>
  ({ start: "", end, eps: 1.3, sales: 57e9, epsChange: null, salesChange: null, epsDerived: false, salesDerived: false, announced, ...more }) as Period;
const before = quarter("2025-10-26", "2025-11-19");
const texts = (q: Period, ...more: [string?, string?]) => reported(q, [before, q], ...more).lines.map((l) => [l.text, l.change ?? ""].join("|"));

test("a card names the day of the announcement and the quarter, and both years' figures", () => {
  const q = quarter("2026-10-25", "2026-11-19", { eps: 2.7, sales: 116e9, epsChange: 107.7, salesChange: 103.4 });
  const { title, day } = reported(q, [before, q]);
  assert.deepEqual([title, day], ["Earnings reported", "19 Nov 2026"]);
  assert.deepEqual(texts(q), ["Quarter ended Oct 2026|", "EPS 2.70 vs 1.30|+108%", "Sales 116B vs 57.0B|+103%"]);
  assert.deepEqual(texts(q, "EUR", "2027-02-18").slice(1), ["EPS EUR 2.70 vs 1.30|+108%", "Sales EUR 116B vs 57.0B|+103%", "Next expected about 18 Feb 2027|"]);
});

test("a card says in words what is from a loss, estimated, adjusted or missing", () => {
  assert.equal(texts(quarter("2026-10-25", "2026-11-19", { eps: 1.6, epsChange: 125, epsFromLoss: true }))[1], "EPS 1.60 vs 1.30|+125% from a loss");
  const estimated = texts(quarter("2026-10-25", "2026-11-19", { epsEstimated: true }));
  assert.deepEqual([estimated[1], estimated[3]], ["EPS ~1.30|", "~ Our estimate, from the profit and the number of shares|"]);
  const adjusted = texts(quarter("2026-10-25", "2026-11-19", { eps: 2, epsChange: 100, adjusted: { filed: "2026-11-01", before: 1, eps: 1.5, epsChange: 15.4 } }));
  assert.equal(adjusted[1], "EPS adj. 2.00 vs 1.00|+100%");
  assert.match(adjusted[3]!, /^Adjusted by the company: .*Official \(GAAP\): 1\.50, \+15\.4%/);
  assert.deepEqual(texts(quarter("2026-10-25", "2026-11-19", { eps: null, sales: null })).slice(1), ["EPS —|", "Sales —|"]);
  assert.match(awaited("2027-02-18").day, /^about 18 Feb 2027$/);
});

test("results without figures yet have a card and a mark that say so", () => {
  const q = quarter("2026-11-27", "2026-12-09", { eps: null, sales: null, awaited: true });
  assert.deepEqual(texts(q, "", "2027-03-10"), ["Quarter ended Nov 2026|", "Figures to follow, once SEC's data has the quarterly report|", "Next expected about 10 Mar 2027|"]);
  const [mark] = marksOf({ quarters: [q], years: [], note: null }, [{ time: "2026-12-09" } as Bar], "D", null);
  assert.deepEqual([mark!.text, mark!.end], ["EPS to follow", "2026-11-27"]);
});

test("results to come stand as many bars after the last as there are sessions, weeks or months", () => {
  // Christmas, New Year's Day and the weekends aren't sessions.
  assert.equal(barsAhead("2026-12-22", "2027-01-05", "D"), 8);
  assert.equal(barsAhead("2026-12-21", "2027-01-19", "W"), 4);
  assert.equal(barsAhead("2026-12-01", "2027-02-18", "M"), 2);
  // It's late: still after the last bar.
  for (const timeframe of ["D", "W", "M"] as const) assert.equal(barsAhead("2026-12-22", "2026-12-20", timeframe), 1);
});

test("marks say EPS and the change; the last known one has the next day in its card", () => {
  const bars = ["2025-11-20", "2026-11-19", "2026-12-22"].map((time) => ({ time }) as Bar);
  const figures = { quarters: [before, quarter("2026-01-25", null), quarter("2026-10-25", "2026-11-19", { epsChange: -12.3, epsFromLoss: true })], years: [], note: null } as Financials;
  const marks = marksOf(figures, bars, "D", "2027-01-05");
  assert.deepEqual(marks.map(({ time, text, end, ahead }) => [time, text, end, ahead]), [["2025-11-20", "EPS", "2025-10-26", undefined], ["2026-11-19", "EPS L -12.3%", "2026-10-25", undefined], ["2026-12-22", "", "", 8]]);
  assert.deepEqual(marks.map((m) => m.card.lines.some((l) => l.text.startsWith("Next expected"))), [false, true, false]);
  assert.equal(marksOf(figures, bars, "D", null).length, 2);
  assert.deepEqual(marksOf(null, [], "D", "2027-01-05"), []);
});

test("a mark is found by its dot first and then by its label", () => {
  const { chart, series, draw } = fakeChart({ a: 20, b: 106, c: 118 }, 50), marks = makeEarningsMarks(chart, series, "blue", "white");
  marks.show(["a", "b", "c"].map((time) => ({ time, text: time, end: time })));
  draw();
  const at = (x: number) => marks.at(x)?.mark.time;
  assert.deepEqual([at(20), at(60), at(108), at(117), at(160), at(250)], ["a", "a", "b", "c", "c", undefined]);
  marks.show([{ time: "a", text: "a", end: "a" }, { time: "c", ahead: 5, text: "", end: "" }]);
  draw();
  assert.deepEqual(marks.seen().map((p) => p.x), [20, 168]);
});
