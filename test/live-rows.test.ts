import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import type { LiveQuote } from "../src/shared/live.ts";
import { newestOf } from "../src/web/live.ts";
import { makeRowTrades } from "../src/web/live-trades.ts";
import { setPastDay } from "../src/web/past.ts";

const NOON = Date.parse("2026-12-23T17:00:00Z"), DAY = "2026-12-23";
let shown: Record<string, LiveQuote>[] = [], known: Record<string, LiveQuote> = {}, add: ReturnType<typeof makeRowTrades>["add"], stepped: () => void, waiting: ReturnType<typeof makeRowTrades>["waiting"];
beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(globalThis, { window: { setTimeout: globalThis.setTimeout } });
  shown = [];
  known = {};
  ({ add, stepped, waiting } = makeRowTrades((symbol) => known[symbol], (quotes) => shown.push(quotes)));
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

test("a trade keeps the day so far that the server last said, and stretches it; an older answer still brings its volume", () => {
  const soFar = { high: 51, low: 49, volume: 1000 };
  known = { KO: { price: 50, change: 0, at: NOON, soFar } };
  trade("KO", 52, 1000);
  trade("KO", 50.5, 2000);
  mock.timers.tick(1000);
  assert.deepEqual(shown[0]!.KO, { price: 50.5, change: 1, at: NOON + 2000, traded: true, soFar: { high: 52, low: 49, volume: 1000 } });
  newestOf(shown[0]!);
  const later = newestOf({ KO: { price: 51, change: 2, at: NOON + 1500, soFar: { high: 52, low: 49, volume: 1200 } } }).KO;
  assert.deepEqual(later, { price: 50.5, change: 1, at: NOON + 2000, traded: true, soFar: { high: 52, low: 49, volume: 1200 } });
});

test("a trade stays over an answer of the same second, but not at the close", () => {
  const opening = Date.parse("2026-12-22T14:30:00Z"), soFar = { high: 51, low: 50, volume: 10 };
  const answer = (at: number, price = 50.1) => ({ OPN: { price, change: 1, at, soFar } });
  const traded = (at: number, price = 50.7) => ({ OPN: { price, change: 1, at, soFar, traded: true as const } });
  newestOf(traded(opening));
  assert.equal(newestOf(answer(opening)).OPN!.price, 50.7);
  assert.equal(newestOf(answer(opening)).OPN!.price, 50.7, "also the next one");
  assert.equal(newestOf(traded(opening, 50.8)).OPN!.price, 50.8, "the next trade counts");
  assert.equal(newestOf(answer(opening + 1000)).OPN!.price, 50.1);
  newestOf(traded(opening + 2000));
  assert.equal(newestOf(answer(opening + 2000)).OPN!.price, 50.7);
  // Also where the day is short.
  for (const close of ["2026-12-22T21:00:00Z", "2026-12-24T18:00:00Z"].map((at) => Date.parse(at))) for (const at of [close - 1000, close]) {
    newestOf(traded(at));
    assert.equal(newestOf(answer(at)).OPN!.price, 50.1);
  }
});

test("what waits for a stock is there for when it's opened, and its row still gets it", () => {
  trade("KO", 50);
  assert.equal(waiting("KO").KO!.price, 50);
  assert.deepEqual(waiting("PG"), {});
  mock.timers.tick(1000);
  assert.equal(shown[0]!.KO!.price, 50);
  assert.deepEqual(waiting("KO"), {});
});
