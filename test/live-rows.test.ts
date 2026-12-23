import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import type { LiveQuote } from "../src/shared/live.ts";
import { newestOf } from "../src/web/live.ts";
import { makeRowTrades } from "../src/web/live-trades.ts";
import { setPastDay } from "../src/web/past.ts";

const NOON = Date.parse("2026-12-23T17:00:00Z"), DAY = "2026-12-23";
let shown: Record<string, LiveQuote>[] = [], known: Record<string, LiveQuote> = {}, add: ReturnType<typeof makeRowTrades>["add"], stepped: () => void;
beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(globalThis, { window: { setTimeout: globalThis.setTimeout } });
  shown = [];
  known = {};
  ({ add, stepped } = makeRowTrades((symbol) => known[symbol], (quotes) => shown.push(quotes)));
});
const trade = (symbol: string, price: number, after = 0, before?: number) => add({ symbol, price, at: NOON + after, day: DAY, ...(before && { before }) });

test("the rows' prices come once a second, all together, each stock's latest", () => {
  known = { KO: { price: 50, change: 25, at: NOON - 20_000 } };
  trade("KO", 50.5);
  trade("PG", 110, 0, 100);
  trade("KO", 51, 500);
  mock.timers.tick(999);
  assert.equal(shown.length, 0);
  mock.timers.tick(1);
  // KO's close before is the server's, PG's the one that came with the trade.
  const rounded = Object.entries(shown[0]!).map(([symbol, { price, change, at }]) => [symbol, price, change!.toFixed(6), at - NOON]);
  assert.deepEqual(rounded, [["KO", 51, "27.500000", 500], ["PG", 110, "10.000000", 0]]);
  mock.timers.tick(5000);
  assert.equal(shown.length, 1);
});

test("while one goes fast from stock to stock the rows wait, and then have the latest", () => {
  stepped();
  trade("KO", 50);
  for (let i = 0; i < 10; i++) { mock.timers.tick(200); trade("KO", 50 + i / 10, i); stepped(); }
  assert.equal(shown.length, 0);
  mock.timers.tick(500);
  assert.deepEqual(shown.map(({ KO }) => KO!.price), [50.9]);
});

test("one that's far off waits for the next, each stock by itself; an older one and one after the day is over don't count", () => {
  known = { KO: { price: 50, change: 0, at: NOON }, PG: { price: 100, change: 0, at: NOON }, WMT: { price: 90, change: 1, at: NOON, whole: { close: 90, high: 91, low: 89, volume: 5 } } };
  trade("KO", 60, 1);
  trade("PG", 130, 1);
  trade("KO", 50.1, 2);
  trade("PG", 130.5, 2);
  trade("KO", 49, -1);
  trade("WMT", 90.5, 5);
  mock.timers.tick(1000);
  assert.deepEqual(Object.entries(shown[0]!).map(([symbol, { price }]) => [symbol, price]), [["KO", 50.1], ["PG", 130.5]]);
});

test("two far-off trades a minute apart don't make each other likely", () => {
  known = { KO: { price: 50, change: 0, at: NOON } };
  trade("KO", 60, 1);
  trade("KO", 60, 60_001);
  mock.timers.tick(1000);
  assert.equal(shown.length, 0);
  trade("KO", 60.1, 60_002);
  mock.timers.tick(1000);
  assert.equal(shown[0]!.KO!.price, 60.1);
});

test("what waits to be drawn doesn't get into a past day", () => {
  trade("KO", 50);
  mock.timers.tick(500);
  setPastDay("2026-10-05");
  mock.timers.tick(1000);
  setPastDay(null);
  mock.timers.tick(5000);
  assert.equal(shown.length, 0);
  trade("KO", 51, 9000);
  mock.timers.tick(1000);
  assert.equal(shown[0]!.KO!.price, 51);
});

test("the first trade of a day counts however far it is from the evening before", () => {
  known = { KO: { price: 50, change: 0, at: NOON - 86_400_000, whole: { close: 50, high: 51, low: 49, volume: 5 } } };
  trade("KO", 40, 0, 50);
  mock.timers.tick(1000);
  assert.equal(shown[0]!.KO!.price, 40);
  assert.ok(Math.abs(shown[0]!.KO!.change! + 20) < 1e-9);
});

test("a trade keeps the day so far that the server last said, and stretches it", () => {
  const soFar = { high: 51, low: 49, volume: 1000 }, price = (quote: LiveQuote) => newestOf({ ROW: quote }).ROW;
  price({ price: 50, change: 1, at: NOON, soFar });
  assert.deepEqual(price({ price: 52, change: 5, at: NOON + 1000 }), { price: 52, change: 5, at: NOON + 1000, soFar: { ...soFar, high: 52 } });
  assert.deepEqual(price({ price: 50.5, change: 2, at: NOON + 500, soFar: { ...soFar, volume: 1200 } }), { price: 52, change: 5, at: NOON + 1000, soFar: { high: 52, low: 49, volume: 1200 } }, "an older answer has the newer volume");
  const next = { price: 60, change: 15, at: NOON + 86_400_000 };
  assert.deepEqual(price(next), next, "nothing of the day before");
});
