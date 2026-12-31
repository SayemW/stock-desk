// With the patterns switched off nothing of them reaches the page, and what was saved with them is kept.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { StockAlert } from "../src/shared/alerts.ts";
import { currentBase, findBases } from "../src/shared/bases.ts";
import { PATTERNS } from "../src/shared/patterns.ts";
import { MEASURES, validRule } from "../src/shared/measures.ts";
import { reportBuilder } from "../src/shared/report-builder.ts";
import { isReport, REPORTS } from "../src/shared/reports.ts";
import type { Bar } from "../src/shared/types.ts";
import { makeAlertStore } from "../src/web/alert-store.ts";
import { makeBases } from "../src/web/bases.ts";
import { choices, goneColumns, layout, withoutGone } from "../src/web/columns.ts";
import { patternPanels, patternReports } from "../src/web/patterns.ts";
import { goneFrom, readScreens, storedScreens } from "../src/web/stored-screens.ts";
import { fakeChart } from "./fake-chart.ts";

const off = { skip: PATTERNS && "the patterns are switched on" };

/** Sixty quiet days, a rise, a dip of 8%, and a breakout on the last day. */
function breakout(): Bar[] {
  const closes = [...Array<number>(60).fill(60)];
  for (const [days, to] of [[60, 100], [10, 92], [20, 99], [1, 102]] as const) {
    const from = closes.at(-1)!;
    for (let i = 1; i <= days; i++) closes.push(from + ((to - from) * i) / days);
  }
  return closes.map((close, i) => ({ time: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
    open: close, high: close + 0.2, low: close - 0.2, close, volume: 200_000 }));
}

function storage(entries: Record<string, unknown>) {
  const kept = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]));
  globalThis.localStorage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } as Storage;
  return (key: string) => JSON.parse(kept.get(key)!) as unknown;
}

test("the chart draws a base only with the patterns on", () => {
  const { chart, series } = fakeChart({}, 40), bars = breakout(), titles: unknown[] = [];
  Object.assign(series, { createPriceLine: ({ title }: { title: string }) => titles.push(title), removePriceLine() {} });
  const drawn = (on: boolean) => makeBases(chart, series, "olive", () => (on ? { currentBase, findBases } : null)).show(bars, bars, "D");
  assert.deepEqual(drawn(false), { markers: [], levels: [] });
  assert.deepEqual(titles, []);
  assert.ok(drawn(true).markers.length);
  assert.deepEqual(titles, ["buy point"]);
});

test("no measure, column, panel or report is about them", off, () => {
  assert.ok(!MEASURES.some((m) => m.id === "toPivot") && !choices.has("toPivot"));
  assert.ok(!validRule({ measure: "toPivot", max: 5 }));
  assert.deepEqual([patternPanels, patternReports], [[], []]);
  assert.deepEqual(Object.keys(REPORTS).filter((name) => !isReport(name)), ["near-buy-point", "breaking-out"]);
  const reports = reportBuilder();
  reports.add("A", "A Co", breakout());
  assert.deepEqual(reports.finish()("breaking-out").rows, []);
});

test("the page and its help don't speak of them", off, () => {
  for (const file of ["index.html", "help.html"]) {
    const text = readFileSync(new URL(`../src/web/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /buy.point|breakout|breaking out|\bbases\b|double bottom|flat base|take a profit|cut a loss/i, file);
  }
});

test("a column on the buy point isn't shown, and is still there after saving", off, () => {
  const read = layout(JSON.stringify({ visible: ["symbol", "toPivot", "price", "gone"], locked: ["symbol", "toPivot"] }));
  assert.deepEqual(read, { visible: ["symbol", "price"], locked: ["symbol"], resting: ["toPivot"] });
  assert.deepEqual(layout(JSON.stringify(read)), read);
});

test("a screen's rule on the buy point rests, and a screen with no other isn't listed but kept", off, () => {
  const rule = { measure: "toPivot", max: 5 }, price = { measure: "price", min: 10 };
  const both = { id: "a", folder: "Mine", name: "Both", rules: [rule, price] }, only = { id: "b", folder: "Mine", name: "Only", rules: [rule] };
  storage({ "stock-desk:screens": [both, only] });
  assert.deepEqual(readScreens(), [{ ...both, rules: [price], resting: [rule] }]);
  const all = storedScreens(JSON.stringify([both, only]));
  assert.deepEqual(all[1], { ...only, rules: [], resting: [rule] });
  assert.deepEqual(storedScreens(JSON.stringify(all)), all);
  assert.throws(() => storedScreens(JSON.stringify([{ ...only, rules: [] }])));
});

test("an alert at a buy point isn't shown, and is still there after saving others", off, async () => {
  const at = (kind: StockAlert["kind"], target: number): StockAlert => ({ symbol: "A", kind, above: true, target, since: 1 });
  const stored = storage({ "stock-desk:alerts": [at("pivot", 11), at("price", 12)] });
  const store = makeAlertStore(() => {});
  assert.ok(store.readable);
  assert.deepEqual(store.all(), [at("price", 12)]);
  assert.ok(store.save([at("price", 13)]));
  assert.deepEqual(stored("stock-desk:alerts"), [at("price", 13), at("pivot", 11)]);
});

test("a rule or column on a rating that isn't shown any more is left out, the rest works, and it says so", () => {
  const price = { measure: "price", min: 10 }, letter = { measure: "pressure", grades: ["A"] }, steady = { measure: "steadiness", max: 30 };
  storage({ "stock-desk:screens": [{ id: "1", folder: "", name: "Both", rules: [letter, steady, price] }, { id: "2", folder: "", name: "Only", rules: [steady] },
    { id: "3", folder: "", name: "Whole", rules: [price] }, { id: "4", folder: "", name: "Through", rules: [{ measure: "in", of: "screen:2", is: true }] }] });
  const all = readScreens(), said = Object.fromEntries(all.map((s) => [s.name, [s.rules.length, goneFrom(s, all)]]));
  assert.deepEqual(said, {
    Both: [1, "Accum/Dist and Earnings Stability are gone: found without that rule."],
    Only: [0, "Earnings Stability is gone: this screen has no other rule. Add one, or delete it."],
    Whole: [1, ""], Through: [1, "Earnings Stability is gone: found without that rule."],
  });
  const view = layout(JSON.stringify({ visible: ["symbol", "steadiness", "price"], locked: ["symbol", "steadiness"] }));
  assert.deepEqual(view, { visible: ["symbol", "price"], locked: ["symbol"], resting: ["steadiness"] });
  assert.equal(goneColumns(view), "Earnings Stability is gone: the table goes on without that column.");
  assert.deepEqual(withoutGone(view), { visible: ["symbol", "price"], locked: ["symbol"] });
});
