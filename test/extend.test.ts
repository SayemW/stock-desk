import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Bar, History } from "../src/shared/types.ts";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-"));
const { extendHistory } = await import("../src/server/yahoo.ts");

const bar = (i: number, close = 100 + i): Bar => ({
  time: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), open: close, high: close, low: close, close, volume: 1000,
});
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => bar(from + i));
const history = (bars: Bar[], more: Partial<History> = {}): History => ({ symbol: "A", bars, splits: [], dividends: [], firstTradeDate: null, fetchedAt: "", ...more });

test("new days go on the end, and a day stored half done is replaced", () => {
  const kept = history([...range(0, 39), { ...bar(39), close: 1, partial: true }], { dividends: [{ date: "2026-01-05", amount: 1 }] });
  const next = extendHistory(kept, history(range(20, 42), { dividends: [{ date: "2026-02-10", amount: 2 }] }))!;
  assert.deepEqual(next.bars, range(0, 42));
  assert.deepEqual(next.dividends!.map((d) => d.amount), [1, 2]);
});

test("the length kept stays the same", () => {
  assert.deepEqual(extendHistory(history(range(0, 505)), history(range(485, 506)))!.bars, range(1, 506));
});

test("a split, a spin-off or a gap asks for the whole history", () => {
  const kept = history(range(0, 40));
  const month = range(20, 42);
  assert.equal(extendHistory(kept, history(month, { splits: [{ date: "2026-02-10", ratio: 2 }] })), null);
  // A spin-off isn't among the splits; it shows only in the older prices.
  assert.equal(extendHistory(kept, history(month.map((b) => ({ ...b, close: b.close * 0.98 })))), null);
  assert.equal(extendHistory(kept, history(range(38, 60))), null);
  assert.equal(extendHistory(kept, history(range(45, 60))), null);
  // Dividends weren't kept in the first databases.
  assert.equal(extendHistory({ ...kept, dividends: undefined }, history(month)), null);
  const split = { date: "2026-01-30", ratio: 2 };
  assert.equal(extendHistory({ ...kept, splits: [split] }, history(month, { splits: [split] }))!.bars.length, 42);
});
