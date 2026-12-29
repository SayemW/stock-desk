// The opening price of a day still trading, which Yahoo has from the day before for a while.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withToday } from "../src/shared/live.ts";
import type { Bar } from "../src/shared/types.ts";

test("a day still trading has no opening price where Yahoo gives the one of the session before", () => {
  // KO, T, CVX and SES of 29 December 2026 at about 14:38 UTC; SES split 1:20 that morning. NVDA of the first second.
  const opens = (before: number, { open, high, low, partial = true }: { open: number; high: number; low: number; partial?: boolean }, had?: number) => {
    const day = (time: string, o: number): Bar => ({ time, open: o, high, low, close: low, volume: 1 });
    const history = { symbol: "A", splits: [], firstTradeDate: null, fetchedAt: "2026-12-29T14:35:00Z", bars: [day("2026-12-28", before), ...(had ? [{ ...day("2026-12-29", had), partial }] : [])] };
    return withToday(history, { bar: { ...day("2026-12-29", open), ...(partial && { partial }) }, previousClose: low })!.bars.at(-1)!.open;
  };
  assert.ok(Number.isNaN(opens(94.32, { open: 94.32, high: 94.76, low: 94.26 })), "within the day's range");
  assert.ok(Number.isNaN(opens(24.47, { open: 24.465, high: 24.6, low: 24.4 })), "half a cent apart");
  assert.ok(Number.isNaN(opens(211.12, { open: 211.12, high: 214.55, low: 213.94 })));
  assert.ok(Number.isNaN(opens(7, { open: 0.35, high: 7.85, low: 6.76 })), "on the shares of before the split");
  assert.ok(Number.isNaN(opens(140.2, { open: 138.655, high: 141.855, low: 141.855 })), "outside the day's range");
  assert.ok(Number.isNaN(opens(94.32, { open: NaN, high: 94.76, low: 94.26 }, 94.32)), "nor does one that the history had come back");
  assert.equal(opens(346.92, { open: 344.31, high: 345.17, low: 344.08 }), 344.31);
  assert.equal(opens(94.32, { open: 94.68, high: 94.76, low: 94.26 }, 94.32), 94.68, "its own one comes in later");
  assert.equal(opens(94.32, { open: 94.32, high: 94.76, low: 94.26, partial: false }), 94.32, "a day that's over can have opened at the same price");
});
