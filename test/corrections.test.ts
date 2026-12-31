import assert from "node:assert/strict";
import { test } from "node:test";
import { corrected, CORRECTIONS } from "../src/shared/corrections.ts";
import type { Bar, History, Split } from "../src/shared/types.ts";

const bar = (time: string, price: number, volume = 1000): Bar => ({ time, open: price, high: price, low: price, close: price, volume });
const history = (symbol: string, bars: Bar[], splits: Split[] = []): History => ({ symbol, bars, splits, firstTradeDate: null, fetchedAt: "" });
const row = { symbol: "TST", date: "2026-03-04", ratio: 0.1, jump: 8, source: "https://example.com/" };

test("the days before a missing split go on today's shares, and the split on the list", () => {
  const raw = history("TST", [bar("2026-03-02", 0.1), bar("2026-03-03", 0.1), bar("2026-03-04", 0.8)], [{ date: "2026-05-01", ratio: 2 }]);
  const after = corrected(raw, [row]);
  assert.deepEqual(after.bars.map((b) => [b.close, b.volume]), [[1, 100], [1, 100], [0.8, 1000]]);
  assert.deepEqual(after.splits, [{ date: "2026-03-04", ratio: 0.1 }, { date: "2026-05-01", ratio: 2 }]);
  // The nightly update runs over what is stored.
  assert.deepEqual(corrected(after, [row]), after);
});

test("a day without a volume, put together from its hours, may stand between the split and the price before it", () => {
  const halved = [bar("2026-03-02", 0.1), bar("2026-03-03", 0.05, 0), bar("2026-03-04", 0.8)];
  const after = corrected(history("TST", halved), [row]);
  assert.deepEqual(after.bars.map((b) => b.close), [1, 0.5, 0.8]);
  assert.deepEqual(corrected(after, [row]), after);
  const traded = history("TST", halved.map((b) => ({ ...b, volume: 1000 })));
  assert.deepEqual(corrected(traded, [row]), traded, "a day with trades is what the jump is from");
  const mended = history("TST", [bar("2026-03-02", 1), bar("2026-03-03", 0.1, 0), bar("2026-03-04", 0.8)]);
  assert.deepEqual(corrected(mended, [row]), mended, "once the days with trades are right, one by its hours doesn't change them again");
});

test("a split that is listed but wasn't applied isn't listed twice", () => {
  const listed = [{ date: "2026-03-04", ratio: 0.1 }];
  const after = corrected(history("TST", [bar("2026-03-03", 0.1), bar("2026-03-04", 0.8)], listed), [row]);
  assert.deepEqual([after.bars[0]!.close, after.splits], [1, listed]);
});

test("a row no longer applies once the source has it right, nor to other stocks or later histories", () => {
  for (const raw of [
    history("TST", [bar("2026-03-03", 1), bar("2026-03-04", 0.8)]),
    history("OTHER", [bar("2026-03-03", 0.1), bar("2026-03-04", 0.8)]),
    history("TST", [bar("2026-03-04", 0.8), bar("2026-03-05", 0.9)]),
  ]) assert.deepEqual(corrected(raw, [row]), raw);
});

test("a split whose prices are right already is only listed, once", () => {
  const raw = history("TST", [bar("2026-03-03", 9), bar("2026-03-04", 9.1)]);
  const after = corrected(raw, [{ ...row, jump: null }]);
  assert.deepEqual(after, { ...raw, splits: [{ date: "2026-03-04", ratio: 0.1 }] });
  assert.deepEqual(corrected(after, [{ ...row, jump: null }]), after);
});

test("a first day without trades is left out if its price is far from the first trade", () => {
  const start = (price: number, volume: number) => corrected(history("NEW", [bar("2026-06-26", price, volume), bar("2026-06-29", 35)])).bars.length;
  assert.deepEqual([start(110.5, 0), start(35.2, 0), start(110.5, 900)], [1, 2, 2]);
  const index = [bar("2026-06-26", 10, 0), bar("2026-06-29", 20, 0)];
  assert.equal(corrected(history("^VIX", index)).bars.length, 2);
});

test("every row has a day, a ratio, and a source", () => {
  for (const c of CORRECTIONS) {
    assert.match(c.date, /^\d{4}-\d\d-\d\d$/);
    assert.match(c.source, /^https:\/\//);
    assert.ok(c.ratio > 0 && Math.abs(Math.log(c.ratio)) > 0.05, c.symbol);
  }
  assert.equal(new Set(CORRECTIONS.map((c) => `${c.symbol} ${c.date}`)).size, CORRECTIONS.length);
});
