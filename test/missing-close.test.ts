// In the evening Yahoo leaves out the latest close for some hours, and has it only in the answer's head.
import assert from "node:assert/strict";
import { test } from "node:test";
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
});

test("the day stays away where the head's price isn't its close", () => {
  const before = [["2026-12-21", 101]];
  assert.deepEqual(days(answer({})), before);
  assert.deepEqual(days(answer({ regularMarketPrice: 102.5, regularMarketTime: CLOSED - 86_400 })), before, "of the day before");
  assert.deepEqual(days(answer({ regularMarketPrice: 102.5, regularMarketTime: CLOSED + 86_400 })), before, "of the day after");
  assert.deepEqual(days(answer({ regularMarketPrice: 51.25, regularMarketTime: CLOSED })), before, "outside the day's range, as after a split");
});

test("a close that is there stays as it is, and an older one that's missing isn't made up", () => {
  const head = { regularMarketPrice: 102.5, regularMarketTime: CLOSED };
  assert.deepEqual(days(answer(head, [101, 103.5])), [["2026-12-21", 101], ["2026-12-22", 103.5]]);
  assert.deepEqual(days(answer(head, [null, 103.5])), [["2026-12-22", 103.5]]);
});
