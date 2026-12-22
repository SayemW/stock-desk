import assert from "node:assert/strict";
import { test } from "node:test";
import { FRAMES, frameOn } from "../src/web/arrangement.ts";
import { layout } from "../src/web/columns.ts";
import { fitting, readLayouts, sameArrangement, withLayout } from "../src/web/layouts.ts";

const one = { name: "Screening", size: "full", folded: true, panel: "news", timeframe: "W", type: "candles",
  indicators: [{ kind: "rsi" as const, values: [14], color: 0 }], columns: { visible: ["symbol", "price", "change"], locked: ["symbol"] } };

test("a layout is read as it was kept, without columns there no longer are", () => {
  assert.deepEqual(readLayouts(JSON.stringify([one])), [one]);
  const old = { ...one, columns: { visible: ["symbol", "gone", "price"], locked: ["gone"] } };
  assert.deepEqual(readLayouts(JSON.stringify([old]))[0]!.columns, { visible: ["symbol", "price"], locked: [] });
});

test("anything else in the storage is passed over, and missing parts get what a new visitor has", () => {
  for (const raw of [null, "{", "3", '{"name":"A"}']) assert.deepEqual(readLayouts(raw), []);
  assert.deepEqual(readLayouts('[null,{"size":"full"},{"name":""},{"name":"A","size":4}]'),
    [{ name: "A", size: "", folded: false, panel: "", timeframe: "", type: "", indicators: [], columns: layout(null) }]);
});

test("a layout is in use while all its parts are, whatever its name and the order of the locks", () => {
  const locks = { ...one, columns: { visible: one.columns.visible, locked: ["price", "symbol"] } };
  assert.ok(sameArrangement(one, { ...one, name: "B" } as typeof one));
  assert.ok(sameArrangement(locks, { ...locks, columns: { ...locks.columns, locked: ["symbol", "price"] } }));
  for (const other of [{ size: "half" }, { folded: false }, { panel: "" }, { timeframe: "D" }, { type: "bars" }, { indicators: [] }, { indicators: [{ ...one.indicators[0]!, values: [9] }] }, { columns: { visible: ["symbol", "change", "price"], locked: ["symbol"] } }])
    assert.ok(!sameArrangement(one, { ...one, ...other }), JSON.stringify(other));
});

test("saving under a name that is there takes its place in the list", () => {
  const all = [one, { ...one, name: "B" }];
  assert.deepEqual(withLayout(all, { ...one, size: "small" }).map((l) => l.name + l.size), ["Screeningsmall", "Bfull"]);
  assert.deepEqual(withLayout(all, { ...one, name: "C" }).map((l) => l.name), ["Screening", "B", "C"]);
});

test("a panel, size or indicator there no longer is gets skipped, and the rest is used", () => {
  const known = { size: ["small", "full"], panel: ["", "news"], timeframe: FRAMES.map(String), type: ["bars", "candles"] };
  const now = { ...one, size: "small", folded: false, panel: "", timeframe: "D", type: "bars" };
  assert.ok(sameArrangement(fitting(one, known, now), one));
  const old = readLayouts(JSON.stringify([{ ...one, size: "huge", panel: "gone", type: "dots", indicators: [{ kind: "gone", values: [1], color: 0 }, ...one.indicators] }]))[0]!;
  const next = fitting(old, known, now);
  assert.deepEqual([next.size, next.panel, next.type, next.folded, next.timeframe], ["small", "", "bars", true, "W"]);
  assert.deepEqual(next.indicators.map((i) => i.kind), ["rsi"]);
  assert.deepEqual(next.columns, one.columns);
});

test("a layout with minutes shows days on a past day, and its minutes again after it", () => {
  const minutes = FRAMES.find((frame) => typeof frame === "number")!;
  assert.equal(frameOn(true, minutes), "D");
  assert.equal(frameOn(false, minutes), minutes);
  assert.equal(frameOn(true, "W"), "W");
});
