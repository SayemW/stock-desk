// For hours after the close Yahoo's own day has only the volume from the head of its answer, which is too low.
import assert from "node:assert/strict";
import { test } from "node:test";
import { barsOf } from "../src/server/bulk.ts";
import { takeAll, type Source } from "../src/server/evening.ts";
import { repaired } from "../src/server/yahoo.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import type { RawStock } from "../src/shared/kept.ts";
import { isEarly, NOT_KNOWN } from "../src/shared/volume.ts";
import { parseChart, type ChartAnswer } from "../src/shared/yahoo-chart.ts";

const DAY = "2026-12-24", CLOSED = closedAt(DAY), DAYS = [DAY];
while (DAYS.length < 30) DAYS.unshift(sessionBefore(DAYS[0]!));

/** Every day 5,000,100 shares, but for the last. */
const answer = (volume: number, regularMarketVolume?: number): ChartAnswer => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "America/New_York", currentTradingPeriod: { regular: { end: CLOSED / 1000 } }, ...(regularMarketVolume !== undefined && { regularMarketVolume }) },
  timestamp: DAYS.map((day) => Date.parse(`${day}T14:30:00Z`) / 1000),
  indicators: { quote: [{ open: DAYS.map(() => 69), high: DAYS.map(() => 71), low: DAYS.map(() => 68), close: DAYS.map(() => 70), volume: DAYS.map((day) => (day === DAY ? volume : 5_000_100)) }] },
}] } });
const last = (given: ChartAnswer, now = CLOSED + 2 * 3_600_000) => parseChart("KO", given, now).bars.at(-1)!;

test("the head's own number to the last share is an early volume, and whole hundreds are a final one", () => {
  // KO on 24 December 2026, two hours after the close and ten.
  assert.deepEqual([last(answer(5_716_914, 5_716_914)).volume, last(answer(7_077_100, 7_077_123)).volume], [NOT_KNOWN, 7_077_100]);
  // A final one can be whole hundreds in both, or odd in the day alone. Nobody traded, and an answer without a head.
  assert.deepEqual([isEarly(700, 700), isEarly(701, 700), isEarly(0, 0), isEarly(701, undefined)], [false, false, false, false]);
});

test("while the day trades its volume so far stays, and the days before are never touched", () => {
  const given = answer(5_716_914, 5_716_914), now = last(given, CLOSED - 60_000);
  assert.deepEqual([now.volume, now.partial], [5_716_914, true]);
  assert.deepEqual(new Set(parseChart("KO", given, CLOSED + 1).bars.slice(0, -1).map((b) => b.volume)), new Set([5_000_100]));
});

test("an index and a stock with a split since go by the same", () => {
  // ^DJI has its volume to the last share in the evening; ^GSPC in thousands, so half of one is for `withoutPartVolumes` to find.
  assert.deepEqual([last(answer(233_653_745, 233_653_745)).volume, last(answer(233_650_000, 233_653_745)).volume, last(answer(1_107_468_000, 1_107_468_000)).volume], [NOT_KNOWN, 233_650_000, 1_107_468_000]);
  // Three for two the next morning: the day's own is on the new shares, the head's on the old.
  const given = answer(10_615_650, 7_077_123);
  given.chart.result![0]!.events = { splits: { a: { date: CLOSED / 1000 + 20 * 3600, numerator: 3, denominator: 2 } } };
  assert.equal(last(given, CLOSED + 21 * 3_600_000).volume, 10_615_650);
});

test("an evening's night has the day without its volume, and the morning's puts the final one in", async (t) => {
  t.mock.method(console, "log", () => {});
  let given = answer(5_716_914, 5_716_914);
  const source = { whole: (symbol: string) => Promise.resolve(parseChart(symbol, given, CLOSED + 3 * 3_600_000)), putRight: (raw) => Promise.resolve(repaired(raw)) } as Partial<Source> as Source;
  const evening = await takeAll(["KO"], DAY, new Map(), source), kept: RawStock = evening.whole.get("KO")!;
  assert.deepEqual([kept.bars.at(-1)!.volume, kept.bars.at(-1)!.close, barsOf("KO").at(-1)!.volume], [NOT_KNOWN, 70, NOT_KNOWN]);
  given = answer(7_077_100, 7_077_123);
  const { whole, changed } = await takeAll(["KO"], DAY, new Map([["KO", kept]]), source);
  assert.deepEqual([whole.size, changed.get("KO")!.map((b) => [b.time, b.volume]), barsOf("KO").at(-1)!.volume], [0, [[DAY, 7_077_100]], 7_077_100]);
});
