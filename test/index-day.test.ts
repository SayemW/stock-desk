// For some hours of the night Yahoo has the latest day of the S&P 500 empty.
import assert from "node:assert/strict";
import { test } from "node:test";
import { takeIndexes } from "../scripts/daily-facts.ts";
import { keepingLastDay } from "../src/server/yahoo.ts";
import { INDEXES } from "../src/shared/market.ts";
import type { History } from "../src/shared/types.ts";

const upTo = (days: string[], partial = false): History => ({
  symbol: "X", splits: [], firstTradeDate: null, fetchedAt: "",
  bars: days.map((time, i) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1, ...(partial && i === days.length - 1 && { partial }) })),
});
const MON = "2026-12-21", TUE = "2026-12-22", WED = "2026-12-23";

test("a night ends at once where an index lacks the day, and says which", async () => {
  await takeIndexes(TUE, () => Promise.resolve(upTo([MON, TUE])));
  // Started late, it may have the next day already.
  await takeIndexes(TUE, () => Promise.resolve(upTo([MON, TUE, WED], true)));
  await assert.rejects(takeIndexes(TUE, (symbol) => Promise.resolve(upTo(symbol === INDEXES[0]!.symbol ? [MON] : [MON, TUE]))),
    { message: `Yahoo has no prices of ${TUE} for S&P 500 yet` });
  // The Dow and the Russell hold up nothing.
  await takeIndexes(TUE, (symbol) => Promise.resolve(upTo(["^DJI", "^RUT"].includes(symbol) ? [MON] : [MON, TUE])));
});

test("a day that was there isn't given up for an answer without it", () => {
  const whole = upTo([MON, TUE]), less = upTo([MON]);
  assert.equal(keepingLastDay(whole, less), whole);
  assert.equal(keepingLastDay(less, whole), whole);
  assert.equal(keepingLastDay(null, less), less);
  // The same day anew, as after a correction.
  const again = upTo([MON, TUE]);
  assert.equal(keepingLastDay(whole, again), again);
  // What was fetched during trading isn't the day's close.
  assert.equal(keepingLastDay(upTo([MON, TUE], true), less), less);
});
