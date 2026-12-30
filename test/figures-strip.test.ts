import assert from "node:assert/strict";
import { test } from "node:test";
import type { Period, ShownPeriod } from "../src/shared/types.ts";
import { reported } from "../src/web/earnings-card.ts";
import { epsTitle, FROM_LOSS } from "../src/web/eps-mark.ts";
import { columns, fitted, rowMiddles, stripOf, whyNone } from "../src/web/figures-strip.ts";

test("each period lies between the last bar of the one before and its own", () => {
  const periods = ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"].map((end) => ({ end }) as Period);
  const times = ["2026-03-30", "2026-04-01", "2026-06-30", "2026-07-01"];
  // The first ended before the bars begin.
  assert.deepEqual(
    columns(periods, times).map((c) => [c.period.end, c.from, c.to]),
    [["2026-03-31", null, "2026-03-30"], ["2026-06-30", "2026-03-30", "2026-06-30"], ["2026-09-30", "2026-06-30", "2026-07-01"]],
  );
});

test("a box says its period and has the year before beside each figure, and the change", () => {
  const period = (end: string, eps: number, epsChange: number | null) => ({ end, eps, epsChange, sales: null, salesChange: null, margin: 10 }) as Period;
  const periods = [period("2025-03-31", 1, null), period("2026-03-31", 1.5, 50)], times = ["2025-03-31", "2026-03-31"];
  const { names, boxes } = stripOf(periods, times, "Quarter");
  assert.deepEqual(names, ["EPS", "Sales", "After-tax margin"]);
  assert.deepEqual(boxes[1]!.headings, ["Quarter ended Mar 2026", "Qtr ended Mar 2026", "Mar 2026", "Mar ’26"]);
  assert.deepEqual([boxes[1]!.after, boxes[1]!.end], ["2025-03-31", "2026-03-31"]);
  assert.deepEqual(boxes[1]!.cells.map((c) => [c.now, c.then, c.percent]), [["1.50", "vs 1.00", "+50.0%"], ["—", "", ""], ["10.0%", "vs 10.0%", ""]]);
  const yearly = stripOf(periods, times, "Year", "EUR");
  assert.deepEqual([yearly.names, yearly.boxes[1]!.headings], [["EPS EUR", "Sales EUR", "After-tax margin"], ["Year ended Mar 2026", "Mar 2026", "Mar ’26"]]);
});

test("a box without figures yet says when the results came, and shorter with less room", () => {
  const period = { end: "2026-11-27", announced: "2026-12-09", awaited: true, eps: null, sales: null, epsChange: null, salesChange: null } as ShownPeriod;
  const [box] = stripOf([period], ["2026-11-27"], "Quarter").boxes;
  assert.equal(box!.headings[0], "Quarter ended Nov 2026");
  assert.deepEqual(box!.awaited, [["reported 9 Dec", "figures to follow"], ["9 Dec", "to follow"], ["9 Dec", "…"]]);
});

test("a change from a loss is marked, that of the sales beside it isn't", () => {
  const period = { end: "2026-03-31", eps: 0.07, epsChange: 125, epsFromLoss: true, sales: 100, salesChange: 5, margin: null } as Period;
  assert.deepEqual(stripOf([period], ["2026-03-31"], "Quarter").boxes[0]!.cells.map((c) => c.percent), ["L +125%", "+5.0%", ""]);
});

test("a box has one form for all its rows, and with less room says less", () => {
  const cell = (now: string, then: string, percent: string, mark = "") => ({ mark, now, then, percent, change: percent ? 1 : null });
  const cells = [cell("adj. 2.70", "vs 1.30", "+108%", "adj. "), cell("57B", "vs 28B", "+103%"), cell("55%", "vs 50%", "")];
  const at = (room: number) => fitted(cells, room, (text) => text.length);
  // The widest of each column, 8 between them and 4 at each edge.
  assert.deepEqual(at(45), { rows: [["adj. 2.70", "vs 1.30", "+108%"], ["57B", "vs 28B", "+103%"], ["55%", "vs 50%", ""]], widths: [9, 7, 5], all: 37 });
  assert.deepEqual(at(44)!.rows, [["adj. 2.70", "+108%"], ["57B", "+103%"], ["55%", ""]]);
  assert.deepEqual(at(29)!.rows, [["adj. +108%"], ["+103%"], ["55%"]]);
  assert.deepEqual(at(17)!.rows, [["+108%"], ["+103%"], ["55%"]]);
  assert.equal(at(12), null);
});

test("a figure from before a receipt's split says so everywhere, its change doesn't, and with little room the word stays without the figure", () => {
  const year = (end: string, eps: number, epsChange: number | null, beforeSplit?: string) =>
    ({ end, announced: end, eps, epsChange, sales: 20e9, salesChange: null, margin: 10, ...(beforeSplit && { beforeSplit }) }) as Period;
  const periods = [year("2024-12-31", 5.16, null, "2026-05-07"), year("2025-12-31", 14.02, 172, "2026-05-07"), year("2026-12-31", 2.9, null)];
  const { boxes } = stripOf(periods, periods.map((p) => p.end), "Year"), said = (i: number) => { const { now, then, percent } = boxes[i]!.cells[0]!; return [now, then, percent]; };
  assert.deepEqual([0, 1, 2].map(said), [["pre-split 5.16", "", ""], ["pre-split 14.02", "vs 5.16", "+172%"], ["2.90", "", ""]]);
  const at = (i: number, room: number) => fitted(boxes[i]!.cells, room, (text) => text.length)?.rows[0];
  assert.deepEqual([at(1, 23), at(1, 13), at(0, 22), at(0, 21), at(0, 16)], [["+172%"], ["+172%"], ["pre-split 5.16", "", ""], ["pre-split"], undefined]);
  const title = "As filed, before the split of May 2026. No report since tells whether the shares were split too";
  assert.deepEqual([epsTitle(periods[1]!), epsTitle(periods[2]!), epsTitle({ ...periods[1]!, epsFromLoss: true })], [title, "", `${FROM_LOSS}. ${title}`]);
  assert.equal(epsTitle({ ...periods[1]!, epsEstimated: true }), `~ Our estimate, from the profit and the number of shares. ${title}`, "both at once");
  assert.deepEqual(reported({ ...periods[0]!, epsEstimated: true }, periods).lines.map((l) => l.text).filter((t) => /pre-split|~/.test(t)), ["EPS pre-split ~5.16", `~ Our estimate, from the profit and the number of shares. ${title}`]);
  assert.deepEqual(reported(periods[1]!, periods).lines.map((l) => l.text), ["Quarter ended Dec 2025", "EPS pre-split 14.02 vs 5.16", "Sales 20.0B vs 20.0B", title]);
});

test("rows never run over each other: a low strip has fewer", () => {
  for (const height of [10, 20, 30, 42, 62, 90]) {
    const middles = rowMiddles(height);
    assert.equal(middles.length, Math.min(4, Math.max(1, Math.floor(height / 14))));
    for (let i = 1; i < middles.length; i++) assert.ok(middles[i]! - middles[i - 1]! >= 14);
  }
});

test("a company without quarters says why, if it has years", () => {
  const years = [{ end: "2025-06-30" } as Period];
  assert.match(whyNone({ quarters: [], years })[0]!, /^SEC's data has only full years/);
  assert.deepEqual([whyNone({ quarters: years, years }), whyNone({ quarters: [], years: [] })], [[], []]);
});
