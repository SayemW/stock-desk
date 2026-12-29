// A split that Yahoo's prices follow already, and that it doesn't list yet, by what is stored.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionBefore } from "../src/shared/calendar.ts";
import { withAhead } from "../src/shared/split-ahead.ts";
import type { Bar, History, Split } from "../src/shared/types.ts";

const DAY = "2026-12-28", NEXT = "2026-12-29", DAYS = [DAY];
while (DAYS.length < 40) DAYS.unshift(sessionBefore(DAYS[0]!));
/** `by`: so many of its old prices make one of these. */
const bars = (by = 1, price = 0.35): Bar[] => DAYS.map((time, i) => {
  const close = Math.round((price + (i % 7) / 100) * by * 10_000) / 10_000;
  return { time, open: close, high: close, low: close, close, volume: 1000 };
});
const history = (all: Bar[], splits: Split[] = []): History => ({ symbol: "AAA", bars: all, splits, firstTradeDate: null, fetchedAt: "" });
const found = (all: History, stored: Bar[], splits: Split[] = []) => withAhead(all, { bars: stored, splits }, DAY).splits.map((s) => [s.date, Number(s.ratio.toFixed(4))]);
const OLD = { date: "2025-06-10", ratio: 0.1 }, SPLIT = { date: NEXT, ratio: 0.05 };

test("prices that have all changed by one ratio, with no split listed, are on the shares of the next session's", () => {
  assert.deepEqual(found(history(bars(20)), bars()), [[NEXT, 0.05]]);
  assert.deepEqual(found(history(bars(0.25, 80)), bars(1, 80)), [[NEXT, 4]]);
  assert.deepEqual(found(history(bars(60, 0.0123)), bars(1, 0.0123)), [[NEXT, 0.0167]], "a stock of a few cents");
  assert.deepEqual(found(history(bars(3.737367), [OLD]), bars(), [OLD]).map(([day]) => day), [OLD.date, NEXT], "of odd shares too");
});

test("nothing is found where the split is listed, or the prices are as they were", () => {
  assert.deepEqual(found(history(bars(20), [SPLIT]), bars()), [[NEXT, 0.05]]);
  assert.deepEqual(found(history(bars(20), [{ ...SPLIT, date: "2026-12-30" }]), bars()), [["2026-12-30", 0.05]], "some days off");
  assert.deepEqual(found(history(bars()), bars()), []);
  assert.deepEqual(found(history(bars(), [SPLIT]), bars()), [[NEXT, 0.05]], "listed, and the prices still on the old shares");
  assert.deepEqual(found(history(bars(), [OLD]), bars()), [[OLD.date, 0.1]], "an old one that wasn't known");
});

test("one that was found stays until it's listed, and goes where the old prices are back", () => {
  assert.deepEqual(found(history(bars(20)), bars(20), [SPLIT]), [[NEXT, 0.05]]);
  assert.deepEqual(found(history(bars(20), [SPLIT]), bars(20), [SPLIT]), [[NEXT, 0.05]]);
  const later = (day: string) => withAhead(history(bars(20)), { bars: bars(20), splits: [SPLIT] }, day).splits;
  assert.deepEqual([later(NEXT), later("2027-01-05"), later("2027-01-06")], [[SPLIT], [SPLIT], []], "still not listed on its own evening");
  assert.deepEqual(found(history(bars()), bars(20), [SPLIT]), []);
  // A split that we found by a jump of the price, and that Yahoo neither lists nor has in its older days: no second one comes of it.
  assert.deepEqual(found(history(bars()), bars(20), [{ ...SPLIT, date: DAY }]), []);
});

test("a spin-off, a correction of some days, and few days in common say nothing", () => {
  assert.deepEqual(found(history(bars(0.8, 80)), bars(1, 80)), []);
  assert.deepEqual(found(history([...bars().slice(0, 30), ...bars(20).slice(30)]), bars()), []);
  assert.deepEqual(found(history(bars(20)), bars().slice(-4)), []);
  assert.deepEqual(withAhead(history(bars(20)), null, DAY).splits, []);
});

test("a split that was listed before the prices followed, or while they still haven't, doesn't count twice", () => {
  assert.deepEqual(found(history(bars(20), [SPLIT]), bars(), [SPLIT]), [[NEXT, 0.05]]);
  // Stored at noon of the split's day with the older days put right by us; in the evening Yahoo has these on the old shares still.
  const noon = [...bars(20).slice(0, -1), { ...bars(20).at(-1)!, partial: true }], evening = [...bars().slice(0, -1), bars(20).at(-1)!];
  assert.deepEqual(found(history(evening, [{ ...SPLIT, date: DAY }]), noon, [{ ...SPLIT, date: DAY }]), [[DAY, 0.05]]);
});
