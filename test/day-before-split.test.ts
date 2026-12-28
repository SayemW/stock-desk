// On the evening before a split Yahoo gives a stock's latest day alone, and lists no split yet.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { rawRecent } from "../src/server/yahoo.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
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
function yahoo(t: TestContext, bars: Bar[], before: number | null, { splits = [] as Split[], paid = 0 } = {}) {
  const asked = { alone: 0 };
  t.mock.timers.enable({ apis: ["Date"], now: now += 60_000 });
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const isAlone = String(url).includes("range=1d"), given = isAlone ? bars.slice(-1) : bars, of = (value: (b: Bar) => number) => given.map(value);
    if (isAlone) asked.alone++;
    return Response.json({ chart: { result: [{
      meta: { exchangeTimezoneName: "America/New_York", firstTradeDate: at("2004-01-02"), ...(isAlone && { chartPreviousClose: before }) }, timestamp: of((b) => at(b.time)),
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
