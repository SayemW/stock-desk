import assert from "node:assert/strict";
import { test } from "node:test";
import { ChartView, pastOn, within } from "../src/web/chart-view.ts";

test("scrolled back further than a stock goes, the view stops at its first bars", () => {
  assert.equal(within(10, 5, 250), 10);
  assert.equal(within(-500, 5000, 250), -500);
  assert.equal(within(-500, 600, 250), -350);
  assert.equal(within(-500, 40, 250), 10);
});

test("another timeframe shows the same days, and at the latest bar stays there", () => {
  const days = ["2026-01-05", "2026-01-06", "2026-01-09", "2026-01-12", "2026-01-16"], weeks = ["2026-01-09", "2026-01-16"];
  assert.equal(pastOn(10, days, weeks), 10);
  assert.equal(pastOn(-3, days, weeks), -1);
  assert.equal(pastOn(-100, days, weeks), -1);
  assert.equal(pastOn(-1, weeks, days), -2);
});

/** A chart whose view the test moves, where frames pass at once; `moved` tells the last view asked for. */
function fake(pixels = 1000) {
  const kept = new Map<string, string>();
  const at = { barSpacing: 6, past: 0 };
  const listeners: (() => void)[] = [];
  const scale = {
    options: () => ({ barSpacing: at.barSpacing }),
    scrollPosition: () => at.past,
    width: () => pixels,
    applyOptions: ({ barSpacing }: { barSpacing: number }) => { at.barSpacing = barSpacing; },
    scrollToPosition: (past: number) => { at.past = past; },
    setVisibleLogicalRange: ({ from, to }: { from: number; to: number }) => Object.assign(at, { barSpacing: pixels / (to - from), past: 10 }),
    subscribeVisibleLogicalRangeChange: (listener: () => void) => listeners.push(listener),
  };
  Object.assign(globalThis, {
    localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) },
    requestAnimationFrame: (then: () => void) => then(),
  });
  const chart = { timeScale: () => scale, panes: () => [{ getSeries: () => [{ data: () => ({ length: 3000 }) }] }], chartElement: () => ({ clientWidth: pixels }) };
  const move = (barSpacing: number, past: number) => {
    Object.assign(at, { barSpacing, past });
    for (const listener of listeners) listener();
  };
  return { at, move, open: (key = "scrolled") => new ChartView(chart as never, key) };
}

test("the view stays over other stocks and a reload, also after one too short for it", () => {
  const { at, move, open } = fake();
  const view = open();
  view.look(3000);
  assert.deepEqual(at, { barSpacing: 1000 / 260, past: 10 });
  move(12, -300);
  for (const count of [3000, 100, 9000]) {
    view.leave();
    // The library doesn't let a shorter stock be scrolled so far.
    move(12, Math.max(-300, 2 - count));
    view.look(count);
  }
  assert.deepEqual(at, { barSpacing: 12, past: -300 });
  // What isn't the user's doing isn't kept.
  view.aside(() => move(3, 0));
  Object.assign(at, { barSpacing: 6, past: 0 });
  open().look(3000);
  assert.deepEqual(at, { barSpacing: 12, past: -300 });
  // The chart within the day has the same bars, and its own place.
  open("scrolled-within").look(3000);
  assert.deepEqual(at, { barSpacing: 12, past: 10 });
});

test("new bars don't move the old ones when scrolled back, and at the latest the view goes along", () => {
  const { at, move, open } = fake();
  const view = open();
  view.look(3000);
  view.grow(1);
  view.look(3001);
  assert.equal(at.past, 10);
  move(5, -50);
  view.grow(2);
  view.look(3003);
  assert.equal(at.past, -52);
});
