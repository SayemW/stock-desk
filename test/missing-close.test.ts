// In the evening Yahoo leaves out the latest close for some hours, and has it only in the answer's head.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readCloses } from "../src/shared/closes.ts";
import type { SparkEntry } from "../src/shared/spark.ts";
import { NOT_KNOWN } from "../src/shared/volume.ts";
import { parseChart } from "../src/shared/yahoo-chart.ts";

const CLOSED = Date.parse("2026-12-22T21:00:01Z") / 1000;

/** Two days of a made-up stock as Yahoo gives them in the evening. */
function answer(meta: { regularMarketPrice?: number; regularMarketTime?: number }, closes: (number | null)[] = [101, null]) {
  return { chart: { result: [{
    meta: { exchangeTimezoneName: "America/New_York", ...meta },
    timestamp: ["2026-12-21T14:30:00Z", "2026-12-22T14:30:00Z"].map((t) => Date.parse(t) / 1000),
    indicators: { quote: [{ open: [100, 103], high: [102, 104.00001], low: [99, 100], close: closes, volume: [500, 600] }] },
  }] } };
}
const days = (given: ReturnType<typeof answer>) => parseChart("X", given).bars.map((b) => [b.time, b.close]);

test("a close that only the head has is taken for its own day", () => {
  assert.deepEqual(parseChart("X", answer({ regularMarketPrice: 102.5, regularMarketTime: CLOSED })).bars.at(-1),
    { time: "2026-12-22", open: 103, high: 104, low: 100, close: 102.5, volume: 600 });
  // At the day's high, which Yahoo rounds differently.
  assert.deepEqual(days(answer({ regularMarketPrice: 104.0002, regularMarketTime: CLOSED })).at(-1), ["2026-12-22", 104.0002]);
  // The last trade, at the bell, a little above or below it: the range takes it in.
  const range = (regularMarketPrice: number) => { const { high, low, close } = parseChart("X", answer({ regularMarketPrice, regularMarketTime: CLOSED })).bars.at(-1)!; return [high, low, close]; };
  assert.deepEqual([range(104.5), range(99.5)], [[104.5, 100, 104.5], [104, 99.5, 99.5]]);
});

test("the day stays away where the head's price isn't its close", () => {
  const before = [["2026-12-21", 101]];
  assert.deepEqual(days(answer({})), before);
  assert.deepEqual(days(answer({ regularMarketPrice: 102.5, regularMarketTime: CLOSED - 86_400 })), before, "of the day before");
  assert.deepEqual(days(answer({ regularMarketPrice: 102.5, regularMarketTime: CLOSED + 86_400 })), before, "of the day after");
  assert.deepEqual(days(answer({ regularMarketPrice: 51.25, regularMarketTime: CLOSED })), before, "outside the day's range, as after a split");
  // The smallest split there is, 21 for 20, of a price at its high and at its low.
  for (const moved of [104 * 21 / 20, 100 * 20 / 21]) assert.deepEqual(days(answer({ regularMarketPrice: moved, regularMarketTime: CLOSED })), before);
});

test("a close that is there stays as it is, and an older one that's missing isn't made up", () => {
  const head = { regularMarketPrice: 102.5, regularMarketTime: CLOSED };
  assert.deepEqual(days(answer(head, [101, 103.5])), [["2026-12-21", 101], ["2026-12-22", 103.5]]);
  assert.deepEqual(days(answer(head, [null, 103.5])), [["2026-12-22", 103.5]]);
});

test("the volume beside such a close is the one given, unless the same day was stored with a higher one", () => {
  const head = { regularMarketPrice: 102.5, regularMarketTime: CLOSED }, stored = (volume: number, close = 102.5) => [{ time: "2026-12-22", open: 103, high: 104, low: 100, close, volume }];
  const volume = (closes: (number | null)[], before?: ReturnType<typeof stored>) => parseChart("X", answer(head, closes), (CLOSED + 60) * 1000, before).bars.at(-1)!.volume;
  assert.deepEqual([volume([101, null]), volume([101, null], stored(700)), volume([101, null], stored(500)), volume([101, null], stored(NOT_KNOWN))], [600, 700, 600, 600]);
  assert.equal(volume([101, null], stored(700, 99)), 600, "another close: it may be on other shares");
  assert.equal(volume([101, 102.5], stored(700)), 600, "a day with a close of its own is as Yahoo has it now");
});

test("two years of closes for many stocks are read the same way, once the session is over", () => {
  const end = Date.parse("2026-12-22T21:00:00Z"), later = end + 3 * 3_600_000;
  function read(meta: Partial<SparkEntry["meta"]>, now = later, close: (number | null)[] = [101, null]) {
    const { timestamp } = answer({}).chart.result[0]!;
    const head = { regularMarketPrice: 102.5, regularMarketTime: CLOSED, regularMarketDayHigh: 104, regularMarketDayLow: 100, currentTradingPeriod: { regular: { end: end / 1000 } }, ...meta };
    const { days, close: found, partial } = readCloses({ spark: { result: [{ symbol: "X", response: [{ meta: head, timestamp, indicators: { quote: [{ close }] } }] }] } }, now).get("X")!;
    return [...days.map((day, i) => [day, found[i]]), partial];
  }
  const before = [["2026-12-21", 101], false], whole = [["2026-12-21", 101], ["2026-12-22", 102.5], false];
  assert.deepEqual(read({}), whole);
  assert.deepEqual(read({}, later, [101, 103.5])[1], ["2026-12-22", 103.5], "one that is there stays");
  assert.deepEqual(read({ currentTradingPeriod: { regular: { end: end / 1000 + 86_400 } } }, end + 16 * 3_600_000), whole, "the next morning, when the head names the session to come");
  assert.deepEqual(read({}, end - 1000), before, "still trading");
  assert.deepEqual(read({ regularMarketTime: CLOSED - 86_400 }), before, "of the day before");
  assert.deepEqual(read({ regularMarketPrice: 104.5 })[1], ["2026-12-22", 104.5], "a little above the day's high");
  assert.deepEqual(read({ regularMarketPrice: 51.25 }), before, "outside the day's range, as after a split");
});
