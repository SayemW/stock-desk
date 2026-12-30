// Only a stock's last days came, with a split: they go on behind the stored ones, or nothing changes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { barsOf } from "../src/server/bulk.ts";
import { takeAll, takeEvening, type Source } from "../src/server/evening.ts";
import { rawRecent, repaired } from "../src/server/yahoo.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import { joined, type Stored } from "../src/shared/cut-join.ts";
import type { RawStock } from "../src/shared/kept.ts";
import { KEPT } from "../src/shared/past-day.ts";
import type { Bar, History, Split } from "../src/shared/types.ts";
import type { ChartAnswer } from "../src/shared/yahoo-chart.ts";

const THURSDAY = "2026-12-24", MONDAY = "2026-12-28", TUESDAY = "2026-12-29";
const DAYS = [THURSDAY];
while (DAYS.length < KEPT) DAYS.unshift(sessionBefore(DAYS[0]!));
const bar = (time: string, price: number, volume = 60_000): Bar => ({ time, open: price, high: price, low: price, close: price, volume });
const OLD: Split = { date: "2025-06-02", ratio: 0.1 };
const stored = (price = 0.2, splits = [OLD]): Stored => ({ bars: DAYS.map((d) => bar(d, price)), splits, dividends: [{ date: "2026-03-02", amount: 0.01 }] });
const cut = (bars: Bar[], splits: Split[], symbol = "X"): History => ({ symbol, bars, splits, dividends: [], firstTradeDate: "2004-01-02", fetchedAt: "" });
const on = (date: string, n: number): Split => ({ date, ratio: 1 / n });
const ends = (h: Pick<History, "bars"> | null) => h && [h.bars.length, h.bars.at(-2)!.close, h.bars.at(-1)!.close];

for (const n of [5, 15, 100]) {
  test(`1 for ${n}: the stored days go onto the new shares, with what the short answer lacks`, () => {
    // It lost a third on the day.
    const all = joined(cut([bar(MONDAY, 0.2 * n * 0.67, 900)], [on(MONDAY, n)]), stored())!;
    assert.deepEqual([all.bars.length, all.bars[0]!.close, all.bars[0]!.volume, all.bars.at(-2)], [KEPT + 1, Number((0.2 * n).toFixed(4)), Math.round(60_000 / n), bar(THURSDAY, Number((0.2 * n).toFixed(4)), Math.round(60_000 / n))]);
    assert.deepEqual([all.splits, all.dividends!.map((d) => Number(d.amount.toFixed(6)))], [[OLD, on(MONDAY, n)], [Number((0.01 * n).toFixed(6))]]);
  });
}

test("a day in common may be on the new shares or still on the old ones, but nothing else", () => {
  const by = (thursday: number, monday = 0.9) => ends(joined(cut([bar(THURSDAY, thursday), bar(MONDAY, monday)], [on(MONDAY, 5)]), stored()));
  assert.deepEqual([by(1), by(0.2), by(0.5)], [[KEPT + 1, 1, 0.9], [KEPT + 1, 1, 0.9], null]);
  // It fell so far that the open alone would say that it's on the old shares.
  assert.deepEqual([by(1, 0.3), by(0.2, 0.3)], [[KEPT + 1, 1, 0.3], null]);
});

test("the last stored day has the close that Yahoo names before the split's day, where ours is that in whole cents", () => {
  // ADBT on 28 December 2026: +17.9% that day, and not the +25.3% that 0.06 times 100 would give.
  const last = (before: number | null, some: Bar[] = [bar(MONDAY, 7.52)]) => joined(cut(some, [on(MONDAY, 100)]), stored(0.06), before)?.bars.slice(-3).map((b) => [b.close, b.high, b.low]);
  assert.deepEqual(last(6.38), [[6, 6, 6], [6.38, 6.38, 6], [7.52, 7.52, 7.52]]);
  for (const other of [null, 7.1, 0.06]) assert.deepEqual(last(other)![1], [6, 6, 6], String(other));
  // The short answer has that day itself, on the new shares or on the old ones.
  assert.deepEqual([last(9.9, [bar(THURSDAY, 6.38), bar(MONDAY, 7.52)])![1], last(9.9, [bar(THURSDAY, 0.06), bar(MONDAY, 7.52)])![1]], [[6.38, 6.38, 6], [6, 6, 6]]);
});

test("a later look at the day of the split mends the close before it, which was stored in whole cents", () => {
  const first = joined(cut([bar(MONDAY, 7.52)], [on(MONDAY, 100)]), stored(0.06))!, look = (before: number | null, some = [bar(MONDAY, 7.52)]) => joined(cut(some, [on(MONDAY, 100)]), first, before);
  assert.deepEqual(ends(first), [KEPT + 1, 6, 7.52]);
  assert.deepEqual([ends(look(6.38)), ends(look(null)), ends(look(9.9))], [[KEPT + 1, 6.38, 7.52], [KEPT + 1, 6, 7.52], [KEPT + 1, 6, 7.52]]);
  // The evening after, with both days in the answer.
  assert.deepEqual(look(6.38, [bar(MONDAY, 7.52), bar(TUESDAY, 7)])!.bars.slice(-3).map((b) => b.close), [6.38, 7.52, 7]);
});

test("a split of odd shares is the same one the evening after, when Yahoo lists it with fewer digits", () => {
  // SMX: 1:3.737367 on 28 December 2026, and 267:1000 that night.
  const first = joined(cut([bar(MONDAY, 7.705)], [on(MONDAY, 3.737367)]), stored(2.44), 9.119173)!;
  const next = joined(cut([bar(MONDAY, 7.705), bar(TUESDAY, 7)], [{ date: MONDAY, ratio: 0.267 }]), first, 9.119173)!;
  assert.deepEqual([next.bars.slice(-3).map((b) => b.close), next.splits.map((x) => x.date)], [[9.119173, 7.705, 7], [OLD.date, MONDAY]]);
  // The day before it is in the answer too, by the ratio with fewer digits.
  const both = joined(cut([bar(THURSDAY, 9.1386), bar(MONDAY, 7.705)], [{ date: MONDAY, ratio: 0.267 }]), first)!;
  assert.deepEqual(both.bars.slice(-2).map((b) => b.close), [9.119173, 7.705]);
});

test("nothing is divided twice", () => {
  // Yahoo had put the stored days on the new shares before the split.
  assert.equal(joined(cut([bar(MONDAY, 0.95)], [on(MONDAY, 5)]), stored(1)), null);
  assert.equal(joined(cut([bar(THURSDAY, 1), bar(MONDAY, 0.95)], [on(MONDAY, 5)]), stored(1)), null);
  // The same one, which was listed two days earlier when the days were stored.
  const before = stored(1, [OLD, on("2026-12-23", 5)]), all = joined(cut([bar(THURSDAY, 1), bar(MONDAY, 0.95)], [on("2026-12-25", 5)]), before)!;
  assert.deepEqual([ends(all), all.splits], [[KEPT + 1, 1, 0.95], [OLD, on("2026-12-25", 5)]]);
});

test("a split that was listed and stored before its day still puts the stored days on the new shares", () => {
  // It halved on the day, so no later repair would see it.
  for (const some of [[bar(MONDAY, 0.5)], [bar(THURSDAY, 0.2), bar(MONDAY, 0.5)], [bar(THURSDAY, 1), bar(MONDAY, 0.5)]]) {
    const all = joined(cut(some, [on(MONDAY, 5)]), stored(0.2, [OLD, on(MONDAY, 5)]))!;
    assert.deepEqual([ends(all), all.splits], [[KEPT + 1, 1, 0.5], [OLD, on(MONDAY, 5)]]);
  }
  // With the stored days on the new shares, too, it isn't certain.
  assert.equal(joined(cut([bar(MONDAY, 0.95)], [on(MONDAY, 5)]), stored(1, [on(MONDAY, 5)])), null);
});

test("stored days that went onto the new shares before the split's first bell aren't divided again", () => {
  const split = on(MONDAY, 5), ahead = stored(1, [OLD, split]), thursday = bar(THURSDAY, 1), monday = (price: number) => bar(MONDAY, price);
  const both = joined(cut([thursday, monday(0.9)], [split]), ahead)!;
  assert.deepEqual([ends(both), both.bars[0]!.close, both.splits], [[KEPT + 1, 1, 0.9], 1, [OLD, split]]);
  assert.deepEqual(both.dividends!.map((d) => d.amount), [0.01], "nor is a dividend");
  assert.deepEqual(ends(joined(cut([monday(0.9)], [split]), ahead, 1)), [KEPT + 1, 1, 0.9], "the day alone, by the close that is named before it");
  assert.equal(joined(cut([monday(0.9)], [split]), ahead), null, "and not without that one");
  assert.equal(joined(cut([thursday, monday(0.9)], [split]), stored(1, [OLD])), null, "nor where the stored days don't know the split");
  // Listed early beside prices on the old shares: Yahoo's day in common may still be on these, too.
  assert.deepEqual(ends(joined(cut([bar(THURSDAY, 0.2), monday(0.9)], [split]), stored(0.2, [OLD, split]))), [KEPT + 1, 1, 0.9]);
  assert.equal(joined(cut([bar(TUESDAY, 0.9)], [split]), ahead, 1), null, "a day is missing between");
  // Yahoo has the day in common in whole cents of the old shares, times the split; ours is the finer one.
  for (const [old, n] of [[0.4637, 10], [0.0638, 100], [0.182, 40]] as const) {
    const exact = Number((old * n).toFixed(4)), cents = Number((Math.round(old * 100) / 100 * n).toFixed(4)), day = on(MONDAY, n);
    assert.deepEqual(ends(joined(cut([bar(THURSDAY, cents), monday(exact * 0.8)], [day]), stored(exact, [OLD, day]))), [KEPT + 1, exact, exact * 0.8], `${old} at 1:${n}`);
  }
});

test("it stays refused without a listed split, by an older one, with one to come, or where a day is missing between", () => {
  const thursday = bar(THURSDAY, 0.2), monday = bar(MONDAY, 1);
  for (const [bars, splits] of [
    [[thursday, monday], []], [[thursday, monday], [OLD]], [[thursday], [on(MONDAY, 5)]], [[thursday, monday], [on(TUESDAY, 5)]],
    [[bar(TUESDAY, 1)], [on(MONDAY, 5)]],
  ] as [Bar[], Split[]][]) assert.equal(joined(cut(bars, splits), stored()), null, JSON.stringify([bars, splits]));
});

test("two evenings with short answers, and a remake between: each day is there once, and it's to be fetched whole first", async (t) => {
  const lines: string[] = [], split = on(MONDAY, 5), before: RawStock = { ...stored(), dividends: stored().dividends!, bars: stored().bars, firstTrade: "2004-01-02", whole: THURSDAY };
  t.mock.method(console, "log", (line: string) => { lines.push(line); });
  const from = (bars: Bar[]): Source => ({
    month: async () => ({ spark: { result: [] } }), five: async () => ({ chart: { result: [] } }), putRight: async (raw) => repaired(raw),
    whole: async (symbol, had) => { const all = joined(cut(bars, [split], symbol), had!); if (!all) throw new Error("refused"); return all; },
  });
  const monday = await takeEvening(["TWO"], MONDAY, new Map([["TWO", before]]), "evening", from([bar(MONDAY, 0.9, 700)])), first = monday.whole.get("TWO")!;
  assert.deepEqual([ends({ bars: barsOf("TWO") }), first.splits, first.whole], [[KEPT, 1, 0.9], [OLD, split], "2000-01-01"]);
  assert.ok(lines.includes("Their last days alone came, put behind the stored ones by a listed split or the close before: TWO"));
  // In the morning the volume is another.
  await takeAll(["TWO"], MONDAY, new Map([["TWO", first]]), from([bar(MONDAY, 0.9, 800)]));
  assert.deepEqual([barsOf("TWO").at(-2)!.close, barsOf("TWO").at(-1)], [1, bar(MONDAY, 0.9, 800)]);
  await takeEvening(["TWO"], TUESDAY, new Map([["TWO", first]]), "evening", from([bar(MONDAY, 0.9, 800), bar(TUESDAY, 1.1, 900)]));
  assert.deepEqual(barsOf("TWO").slice(-3), [bar(THURSDAY, 1, 12_000), bar(MONDAY, 0.9, 800), bar(TUESDAY, 1.1, 900)]);
});

test("Yahoo's own short answer, twice, ends behind the stored days", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: closedAt(MONDAY) + 300_000 });
  const at = (day: string) => Date.parse(`${day}T14:30:00Z`) / 1000;
  t.mock.method(globalThis, "fetch", async () => Response.json({ chart: { result: [{
    meta: { exchangeTimezoneName: "America/New_York", firstTradeDate: at("2004-01-02") }, timestamp: [at(THURSDAY), at(MONDAY)], events: { splits: { one: { date: at(MONDAY), numerator: 1, denominator: 100 } } },
    indicators: { quote: [{ open: [20, 14], high: [20, 14], low: [20, 14], close: [20, 14], volume: [600, 900] }] },
  }] } } satisfies ChartAnswer));
  const all = await rawRecent("ADBT", stored());
  assert.deepEqual([ends(all), all.splits], [[KEPT + 1, 20, 14], [OLD, { date: MONDAY, ratio: 0.01 }]]);
  // The repair of splits finds nothing to do in it.
  assert.deepEqual(repaired(all).bars, all.bars);
  await assert.rejects(rawRecent("ADBT", stored(3)), /Only the days since 2026-12-24 came for ADBT/);
});
