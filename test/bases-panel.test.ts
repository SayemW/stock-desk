import assert from "node:assert/strict";
import { test } from "node:test";
import { currentBase, type Base } from "../src/shared/bases.ts";
import { baseFacts } from "../src/web/bases-panel.ts";

const base: Base = {
  type: "flat base", start: "2026-01-05", end: "2026-03-02", high: 100, low: 90, lowDay: "2026-02-02",
  pivot: 100.1, depth: 10, weeks: 8, stage: 2, status: "broken out", volumeRatio: 1.1,
};
const bar = (time: string) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 });

test("the panel's figures for a breakout and for a base still forming", () => {
  const out = Object.fromEntries(baseFacts(base, 105.105));
  assert.deepEqual([out["Buy point"], out["Price from it"], out["Breakout day"], out["Breakout volume"]], ["100.10", "+5.0%", "2026-03-02", "1.1× average (light)"]);
  assert.equal(Object.fromEntries(baseFacts({ ...base, volumeRatio: 1.37 }, 105))["Breakout volume"], "1.4× average");
  const forming = Object.fromEntries(baseFacts({ ...base, status: "forming", volumeRatio: null }, 95));
  assert.deepEqual([forming["Status"], forming["Breakout day"], forming["Breakout volume"]], ["Forming", "Not yet", undefined]);
});

test("a base is current while forming, or for a while after its breakout", () => {
  const after = (days: number) => [bar(base.end), ...Array.from({ length: days }, (_, i) => bar(`2026-04-${i}`))];
  assert.equal(currentBase([base], after(39)), base);
  assert.equal(currentBase([base], after(40)), undefined);
  assert.equal(currentBase([{ ...base, status: "failed" }], after(1)), undefined);
  assert.ok(currentBase([{ ...base, status: "forming" }], after(100)));
});
