// The opening price of a day still trading, which Yahoo has from the day before for a while.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withToday, type LiveQuote } from "../src/shared/live.ts";
import type { Bar, History } from "../src/shared/types.ts";
import { makeToday } from "../src/web/today.ts";

// 09:38 and 09:55 in New York.
const EARLY = Date.parse("2026-12-29T14:38:00Z"), LATER = Date.parse("2026-12-29T14:55:00Z");
type Day = { open: number; high: number; low: number; partial?: boolean };
const day = (time: string, { open, high, low, partial = true }: Day): Bar => ({ time, open, high, low, close: low, volume: 1, ...(partial && { partial }) });
/** The history up to 28 December, whose open was `before`, and with `had` as the open of a day fetched on the 29th. */
const upTo = (before: number, today: Day, had?: number): History => ({
  symbol: "A", splits: [], firstTradeDate: null, fetchedAt: "2026-12-29T14:35:00Z",
  bars: [day("2026-12-28", { ...today, open: before, partial: false }), ...(had ? [day("2026-12-29", { ...today, open: had })] : [])],
});
const joined = (at: number, before: number, today: Day, had?: number) => withToday(upTo(before, today, had), { bar: day("2026-12-29", today), previousClose: today.low, at })!.bars.at(-1)!;

test("in the first minutes a day has no opening price where Yahoo gives the one of the session before", () => {
  // KO, T, CVX and SES of 29 December 2026 at about 14:38 UTC; SES split 1:20 that morning. NVDA of the first second.
  const open = (before: number, today: Day, had?: number) => joined(EARLY, before, today, had).open;
  assert.ok(Number.isNaN(open(94.32, { open: 94.32, high: 94.76, low: 94.26 })), "within the day's range");
  assert.ok(Number.isNaN(open(24.47, { open: 24.465, high: 24.6, low: 24.4 })), "half a cent apart");
  assert.ok(Number.isNaN(open(211.12, { open: 211.12, high: 214.55, low: 213.94 })));
  assert.ok(Number.isNaN(open(7, { open: 0.35, high: 7.85, low: 6.76 })), "on the shares of before the split");
  assert.ok(Number.isNaN(open(140.2, { open: 138.655, high: 141.855, low: 141.855 })), "outside the day's range");
  assert.ok(Number.isNaN(open(94.32, { open: NaN, high: 94.76, low: 94.26 }, 94.32)), "nor does one that the history had come back");
  assert.equal(open(346.92, { open: 344.31, high: 345.17, low: 344.08 }), 344.31);
  assert.equal(open(94.32, { open: 94.57, high: 94.76, low: 94.26 }, 94.32), 94.57, "its own one comes in later");
  assert.equal(open(94.32, { open: 94.32, high: 94.76, low: 94.26, partial: false }), 94.32, "a day that's over can have opened at the same price");
});

test("after that it counts, also a little outside the range, which takes it in as in the evening", () => {
  assert.equal(joined(LATER, 94.32, { open: 94.32, high: 94.76, low: 94.26 }).open, 94.32, "one in twenty opens where the day before did");
  const { open, high, low } = joined(LATER, 310.37, { open: 310.96, high: 311.81, low: 311 });
  assert.deepEqual([open, high, low], [310.96, 311.81, 310.96], "JPM at 14:46 UTC");
  assert.ok(Number.isNaN(joined(LATER, 7, { open: 0.35, high: 7.85, low: 6.76 }).open));
});

test("one from the first minutes doesn't come back with a later price from the row", () => {
  const today = makeToday(), had = { open: 94.32, high: 94.76, low: 94.26 }, history = { ...upTo(94.32, had), fetchedAt: "2026-12-29T14:31:00Z" };
  const row = (at: number): Record<string, LiveQuote> => ({ A: { price: 94.5, change: 0, at, soFar: { high: 94.8, low: 94.2, volume: 9 } } });
  const open = () => withToday(history, today.since(history)!)!.bars.at(-1)!.open;
  today.hear({ today: { symbol: "A", bar: day("2026-12-29", had), previousClose: 94.5, at: EARLY }, quotes: row(EARLY + 60_000) });
  assert.ok(Number.isNaN(open()));
  today.hear({ today: null, quotes: row(LATER) });
  assert.ok(Number.isNaN(open()));
  today.hear({ today: { symbol: "A", bar: day("2026-12-29", { ...had, open: 94.57 }), previousClose: 94.5, at: LATER + 1000 }, quotes: {} });
  assert.equal(open(), 94.57);
});
