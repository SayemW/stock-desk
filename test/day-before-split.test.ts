// On the evening before a split Yahoo gives a stock's latest day alone, and lists no split yet.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { history, rawRecent, recentHistory, updatedHistory } from "../src/server/yahoo.ts";
import { saveHistory } from "../src/server/bulk.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import { isEve } from "../src/shared/catch-up.ts";
import type { Stored } from "../src/shared/cut-join.ts";
import { KEPT } from "../src/shared/past-day.ts";
import type { Bar, Split } from "../src/shared/types.ts";
import type { ChartAnswer } from "../src/shared/yahoo-chart.ts";

const THURSDAY = "2026-12-24", MONDAY = "2026-12-28", DAYS = [THURSDAY];
while (DAYS.length < KEPT) DAYS.unshift(sessionBefore(DAYS[0]!));
const bar = (time: string, price: number, volume = 60_000): Bar => ({ time, open: price, high: price, low: price, close: price, volume });
const OLD: Split = { date: "2025-06-02", ratio: 0.1 }, PAID = { date: "2026-03-02", amount: 0.01 };
const stored = (price: number, more: Partial<Stored> = {}): Stored => ({ bars: DAYS.map((d) => bar(d, price)), splits: [OLD], dividends: [PAID], ...more });
const at = (day: string) => Date.parse(`${day}T14:30:00Z`) / 1000;

/** Each time a minute later: requests are spaced by a clock, and one that stood still would have them wait for all before. */
let now = closedAt(MONDAY) + 1_500_000;

/** Yahoo has `bars` alone, and names `before` as the close before the latest day. Counts the questions for that one day. */
function yahoo(t: TestContext, bars: Bar[], before: number | null, { splits = [] as Split[], paid = 0, whole = false, named = null as number | null } = {}) {
  const asked = { alone: 0 };
  t.mock.timers.enable({ apis: ["Date"], now: now += 60_000 });
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const isAlone = String(url).includes("range=1d"), given = isAlone ? bars.slice(-1) : bars, of = (value: (b: Bar) => number) => given.map(value);
    if (isAlone) asked.alone++;
    return Response.json({ chart: { result: [{
      meta: { exchangeTimezoneName: "America/New_York", firstTradeDate: at(whole ? DAYS[0]! : "2004-01-02"), ...(isAlone ? { chartPreviousClose: before } : named !== null && { chartPreviousClose: named }) }, timestamp: of((b) => at(b.time)),
      events: { splits: Object.fromEntries(splits.map((s) => [s.date, { date: at(s.date), numerator: 1, denominator: 1 / s.ratio }])), ...(paid && { dividends: { one: { date: at(MONDAY), amount: paid } } }) },
      indicators: { quote: [{ open: of((b) => b.open), high: of((b) => b.high), low: of((b) => b.low), close: of((b) => b.close), volume: of((b) => b.volume) }] },
    }] } } satisfies ChartAnswer);
  });
  return asked;
}

test("the latest day goes behind the stored ones where it names their last close, and nothing stored is lost", async (t) => {
  yahoo(t, [bar(MONDAY, 1.55)], 1.35);
  const all = await rawRecent("BOXL", stored(1.35));
  assert.deepEqual([all.bars.length, all.bars.slice(-2), all.splits, all.dividends, "isJoined" in all], [KEPT + 1, [bar(THURSDAY, 1.35), bar(MONDAY, 1.55)], [OLD], [PAID], true]);
  assert.equal(all.wasCut, true, "the next price can be on other shares");
});

test("the mark of a cut answer goes with the first whole one, and one that lists the split has none", async (t) => {
  await t.test("whole", async (t) => { yahoo(t, [...DAYS.map((d) => bar(d, 1.35)), bar(MONDAY, 1.55)], null, { whole: true }); assert.equal((await rawRecent("BOXL", stored(1.35))).wasCut, undefined); });
  await t.test("the split is listed", async (t) => {
    yahoo(t, [bar(MONDAY, 15.5)], 1.35, { splits: [{ date: MONDAY, ratio: 0.1 }] });
    const all = await rawRecent("BOXL", stored(1.35));
    assert.deepEqual([all.bars.at(-2)!.close, all.wasCut], [13.5, undefined]);
  });
  await t.test("nothing is stored", async (t) => { yahoo(t, [bar(MONDAY, 1.55)], 1.35); const all = await rawRecent("BOXL"); assert.deepEqual([all.bars.length, all.wasCut], [1, true]); });
});

test("a split listed for the next session leaves the mark, and isn't in the figures until its day has come", async (t) => {
  const LISTED: Split = { date: "2026-12-29", ratio: 0.1 }, eve = [bar(MONDAY, 1.55)];
  await t.test("nothing is stored", async (t) => {
    yahoo(t, eve, 1.35, { splits: [OLD, LISTED] });
    const all = await recentHistory("BOXL");
    assert.deepEqual([all.bars, all.splits, all.wasCut], [eve, [OLD], true]);
  });
  for (const [name, bars] of [["the days before it are", stored(1.35).bars], ["that day is, too", [...stored(1.35).bars, bar(MONDAY, 1.55)]]] as const)
    await t.test(`${name} stored`, async (t) => {
      yahoo(t, eve, 1.35, { splits: [LISTED] });
      const all = await updatedHistory("BOXL", stored(1.35, { bars: [...bars] }));
      assert.deepEqual([all.bars.length, all.bars.slice(-2), all.splits, all.wasCut], [KEPT, [bar(THURSDAY, 1.35), ...eve], [OLD], true]);
      t.mock.reset();
      yahoo(t, [bar(LISTED.date, 15.9)], 1.55, { splits: [LISTED] });
      const next = await updatedHistory("BOXL", all as Stored);
      assert.deepEqual([next.bars.slice(-3).map((b) => b.close), next.splits, next.wasCut], [[13.5, 15.5, 15.9], [OLD, LISTED], undefined]);
    });
  await t.test("the stored days are on the new shares already", async (t) => {
    yahoo(t, eve, 1.35, { splits: [LISTED] });
    await assert.rejects(rawRecent("BOXL", stored(13.5, { splits: [OLD, LISTED] })), /Only the days since/);
  });
  await t.test("its day has come", async (t) => {
    yahoo(t, [bar(LISTED.date, 15.9)], 1.55, { splits: [LISTED] });
    const all = await recentHistory("BOXL");
    assert.deepEqual([all.splits, all.wasCut], [[LISTED], undefined]);
  });
});

test("a month that comes with a day missing isn't one that was cut", async (t) => {
  yahoo(t, [...DAYS.slice(-20).toSpliced(-2, 1).map((d) => bar(d, 1.35)), bar(MONDAY, 1.4)], null);
  const all = await updatedHistory("THIN", stored(1.35));
  assert.deepEqual([all.bars.length, all.bars.at(-1)!.close, all.wasCut], [KEPT, 1.4, undefined]);
});

test("a stock is on the eve of a split where days of the last week are missing, not where Yahoo has none from long ago", () => {
  const eve = (days: string[], splits: Split[] = [], firstTradeDate = "2004-01-02") => isEve({ bars: days.map((d) => bar(d, 1)), splits, firstTradeDate }, MONDAY), week = [...DAYS.slice(-5), MONDAY];
  assert.deepEqual([eve([MONDAY]), eve([THURSDAY, MONDAY]), eve(week.slice(1))], [true, true, true]);
  assert.deepEqual([eve(week), eve([...DAYS, MONDAY])], [false, false], "a ticker since a month ago");
  assert.deepEqual([eve([MONDAY], [], MONDAY), eve([MONDAY], [], "2026-12-18")], [false, false], "it has just come to the market");
  assert.deepEqual([eve([MONDAY], [{ date: MONDAY, ratio: 0.1 }]), eve([MONDAY], [OLD])], [false, true]);
});

test("a later look on the same evening has the newer close and volume, and the day once", async (t) => {
  yahoo(t, [bar(MONDAY, 1.5, 90_000)], 1.35);
  const { bars } = await rawRecent("BOXL", { ...stored(1.35), bars: [...stored(1.35).bars, bar(MONDAY, 1.55, 100)] });
  assert.deepEqual([bars.length, bars.at(-2), bars.at(-1)], [KEPT + 1, bar(THURSDAY, 1.35), bar(MONDAY, 1.5, 90_000)]);
});

test("it stays refused where the close before is another or missing, a split or a dividend is there, or a session is missing between", async (t) => {
  const refused = /Only the days since/;
  await t.test("on other shares", async (t) => { yahoo(t, [bar(MONDAY, 13.5)], 13.4); await assert.rejects(rawRecent("X", stored(1.35)), refused); });
  // The split says 1 for 10 and the price doesn't: `joined` has refused it.
  await t.test("a listed split", async (t) => { const asked = yahoo(t, [bar(MONDAY, 1.4)], 1.35, { splits: [{ date: MONDAY, ratio: 0.1 }] }); await assert.rejects(rawRecent("X", stored(1.35)), refused); assert.equal(asked.alone, 0); });
  await t.test("a stored split of that day", async (t) => { yahoo(t, [bar(MONDAY, 1.4)], 1.35); await assert.rejects(rawRecent("X", stored(1.35, { splits: [OLD, { date: MONDAY, ratio: 0.1 }] })), refused); });
  await t.test("no close before", async (t) => { yahoo(t, [bar(MONDAY, 1.4)], null); await assert.rejects(rawRecent("X", stored(1.35)), refused); });
  await t.test("a dividend that day", async (t) => { yahoo(t, [bar(MONDAY, 1.4)], 1.35, { paid: 0.05 }); await assert.rejects(rawRecent("X", stored(1.35)), refused); });
  await t.test("the session before isn't stored, and the close differs by less than half a cent", async (t) => { yahoo(t, [bar(MONDAY, 0.1552)], 0.1346); await assert.rejects(rawRecent("X", stored(0.131, { bars: stored(0.131).bars.slice(0, -1) })), refused); });
  await t.test("two new days", async (t) => { yahoo(t, [bar(THURSDAY, 1.35), bar(MONDAY, 1.4)], 1.35); await assert.rejects(rawRecent("X", stored(1.35, { bars: stored(1.35).bars.slice(0, -1) })), refused); });
});

test("where an answer comes whole on the day of a split, the close before is the one that Yahoo names, not cents times the split", async (t) => {
  const split = { date: MONDAY, ratio: 0.01 }, days = [...DAYS.map((d) => bar(d, 6)), bar(MONDAY, 7.52)];
  const read = async (t: TestContext, named: number | null, splits: Split[]) => {
    const asked = yahoo(t, days, named, { splits, whole: true }), { bars } = await rawRecent("ADBT", null);
    return [bars.at(-2)!.high, bars.at(-2)!.close, bars.at(-1)!.close, asked.alone];
  };
  await t.test("the rounding is gone", async (t) => { assert.deepEqual(await read(t, 6.38, [split]), [6.38, 6.38, 7.52, 1]); });
  await t.test("nor is it off by a ratio of odd shares that was cut to three digits", async (t) => {
    // SMX, 1:3.737367 on 28 December: 2.44 became 9.1386 by 267:1000.
    yahoo(t, [...DAYS.map((d) => bar(d, 9.1386)), bar(MONDAY, 7.705)], 9.11917, { splits: [{ date: MONDAY, ratio: 0.267 }], whole: true });
    assert.equal((await rawRecent("SMX", null)).bars.at(-2)!.close, 9.11917);
  });
  await t.test("another close than by a rounding changes nothing", async (t) => { assert.deepEqual(await read(t, 6.6, [split]), [6, 6, 7.52, 1]); });
  await t.test("neither does an answer without one", async (t) => { assert.deepEqual(await read(t, null, [split]), [6, 6, 7.52, 1]); });
  await t.test("and without a split that day it isn't asked for", async (t) => { assert.deepEqual(await read(t, 6.38, [OLD]), [6, 6, 7.52, 0]); });
});

test("after the bell of a split's day a stock that hasn't traded has its last close on the new shares, with the split", async (t) => {
  const LISTED: Split = { date: "2026-12-29", ratio: 0.1 }, tuesday = at(LISTED.date) * 1000;
  const look = async (t: TestContext, minutes: number, close: number, named: number) => {
    now = Math.max(now, tuesday + minutes * 60_000);
    yahoo(t, [bar(MONDAY, close)], named, { splits: [LISTED], named });
    const all = await recentHistory("LATE");
    return [all.bars.at(-1)!.close, all.splits, all.wasCut];
  };
  await t.test("a minute later it's still as before", async (t) => assert.deepEqual(await look(t, 1, 1.55, 1.35), [1.55, [], true]));
  await t.test("then it's on the new ones", async (t) => assert.deepEqual(await look(t, 8, 15.5, 15.5), [15.5, [LISTED], undefined]));
  await t.test("the chart keeps its stored days as they are, without the split", async (t) => {
    saveHistory({ symbol: "LATE", ...stored(1.35), bars: [...stored(1.35).bars, bar(MONDAY, 1.55)], firstTradeDate: "2004-01-02", fetchedAt: "" });
    yahoo(t, [bar(MONDAY, 15.5)], 15.5, { splits: [LISTED], named: 15.5 });
    const all = await history("LATE");
    assert.deepEqual([all.bars.slice(-2).map((b) => b.close), all.splits], [[1.35, 1.55], [OLD]]);
  });
});

test("the same close twice isn't a sign for that before the bell", async (t) => {
  now = closedAt("2026-12-29");
  yahoo(t, [bar("2026-12-29", 1.55)], 1.55, { splits: [{ date: "2026-12-30", ratio: 0.1 }], named: 1.55 });
  const all = await recentHistory("CALM");
  assert.deepEqual([all.splits, all.wasCut], [[], true]);
});
