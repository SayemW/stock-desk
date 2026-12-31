import assert from "node:assert/strict";
import { test } from "node:test";
import { FRAMES, frameOn } from "../src/web/arrangement.ts";
import { layout } from "../src/web/columns.ts";
import { keptForm, READY } from "../src/shared/lines.ts";
import { fitting, readLayouts, sameArrangement, withLayout, withoutLayout } from "../src/web/layouts.ts";

/** As it goes into the storage. */
const stored = (layout: typeof one, indicators: readonly object[] = keptForm(layout.indicators)) => ({ ...layout, indicators });
const one = { name: "Screening", parts: { table: { size: 300, away: false }, block: { size: null, away: true } }, panel: "news", timeframe: "W", type: "candles",
  indicators: [{ kind: "rsi" as const, values: [14], color: 0, strip: true as const }], columns: { visible: ["symbol", "price", "change"], locked: ["symbol"] } };

test("a layout is read as it was kept, without columns there no longer are", () => {
  assert.deepEqual(readLayouts(JSON.stringify([stored(one)])), [one]);
  // One from before the two averages could be taken off.
  assert.deepEqual(readLayouts(JSON.stringify([one]))[0]!.indicators.map((i) => i.color), [6, 7, 0]);
  const old = { ...one, columns: { visible: ["symbol", "gone", "price"], locked: ["gone"] } };
  assert.deepEqual(readLayouts(JSON.stringify([old]))[0]!.columns, { visible: ["symbol", "price"], locked: [] });
});

test("anything else in the storage is passed over, and missing parts get what a new visitor has", () => {
  for (const raw of [null, "{", "3", '{"name":"A"}']) assert.deepEqual(readLayouts(raw), []);
  assert.deepEqual(readLayouts('[null,{"panel":"news"},{"name":""},{"name":"A","parts":4}]'),
    [{ name: "A", parts: {}, panel: "", timeframe: "", type: "", indicators: [...READY], columns: layout(null) }]);
});

test("a layout is in use while all its parts are, whatever its name and the order of the locks", () => {
  const locks = { ...one, columns: { visible: one.columns.visible, locked: ["price", "symbol"] } };
  assert.ok(sameArrangement(one, { ...one, name: "B" } as typeof one));
  assert.ok(sameArrangement(locks, { ...locks, columns: { ...locks.columns, locked: ["symbol", "price"] } }));
  for (const other of [{ parts: { ...one.parts, table: { size: 200, away: false } } }, { parts: { ...one.parts, block: { size: null, away: false } } }, { panel: "" }, { timeframe: "D" }, { type: "bars" }, { indicators: [] }, { indicators: [{ ...one.indicators[0]!, values: [9] }] }, { columns: { visible: ["symbol", "change", "price"], locked: ["symbol"] } }])
    assert.ok(!sameArrangement(one, { ...one, ...other }), JSON.stringify(other));
});

test("saving under a name that is there takes its place in the list", () => {
  const all = [one, { ...one, name: "B" }];
  assert.deepEqual(withLayout(all, { ...one, panel: "" }).map((l) => l.name + l.panel), ["Screening", "Bnews"]);
  assert.deepEqual(withLayout(all, { ...one, name: "C" }).map((l) => l.name), ["Screening", "B", "C"]);
});

test("a deleted layout goes from the old list too, and nothing else of it changes", () => {
  const old = JSON.stringify([null, { name: "A", newer: [1] }, { name: "B" }]);
  assert.equal(withoutLayout(old, "B"), JSON.stringify([null, { name: "A", newer: [1] }]));
  assert.deepEqual([withoutLayout(old, "C"), withoutLayout("{broken", "A"), withoutLayout("3", "A")], [old, "{broken", "3"]);
});

test("a panel, part or indicator there no longer is gets skipped, and the rest is used", () => {
  const known = { panel: ["", "news"], timeframe: FRAMES.map(String), type: ["bars", "candles"] };
  const now = { ...one, parts: { table: { size: 90, away: false }, block: { size: null, away: false } }, panel: "", timeframe: "D", type: "bars" };
  assert.ok(sameArrangement(fitting(one, known, now), one));
  const old = readLayouts(JSON.stringify([{ ...stored(one, [...keptForm([]), { kind: "gone", values: [1], color: 1 }, ...one.indicators]), parts: { gone: { size: 5, away: false }, block: { size: null, away: true } }, panel: "gone", type: "dots" }]))[0]!;
  const next = fitting(old, known, now);
  assert.deepEqual([next.parts, next.panel, next.type, next.timeframe], [{ table: now.parts.table, block: old.parts.block }, "", "bars", "W"]);
  assert.deepEqual(next.indicators.map((i) => i.kind), ["rsi"]);
  assert.deepEqual(next.columns, one.columns);
});

test("a layout with minutes shows days on a past day, and its minutes again after it", () => {
  const minutes = FRAMES.find((frame) => typeof frame === "number")!;
  assert.equal(frameOn(true, minutes), "D");
  assert.equal(frameOn(false, minutes), minutes);
  assert.equal(frameOn(true, "W"), "W");
});
