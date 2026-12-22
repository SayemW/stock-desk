import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAlerts, levelOf, turn, type Known, type Minute, type Source, type Watched } from "../src/shared/alert-check.ts";
import type { SparkDay } from "../src/shared/spark.ts";

const clock = (time: string, day = "2026-12-22") => Date.parse(`${day}T${time}:00-05:00`);
const NOW = clock("12:30");
const alert = (more: Partial<Watched> = {}): Watched => ({ symbol: "A", kind: "price", above: true, target: 110, since: clock("11:00"), ...more });
const known = (more: Partial<Known> = {}): Known => ({ day: "2026-12-21", close: 100, mean49: 105, mean199: 90, splits: [], ...more });
const day = (more: Partial<SparkDay> = {}): SparkDay => ({ price: 104, at: NOW, previousClose: 100, high: 104, low: 99, volume: 1e6, ...more });
const minute = (time: string, high: number, low = high - 1): Minute => ({ at: clock(time) / 1000, high, low });

/** A stand-in for the price source that counts what it's asked for. */
function source(days: Record<string, SparkDay> | null, minutes: Minute[] | null = [], of: Known | null = known()) {
  const asked = { days: 0, minutes: 0 };
  const from: Source = {
    known: () => of,
    async days() { asked.days++; if (!days) throw new Error("down"); return new Map(Object.entries(days)); },
    async minutes() { asked.minutes++; if (!minutes) throw new Error("down"); return minutes; },
  };
  return { asked, from };
}

test("a price at the level is met, with when and at what price", async () => {
  const { from, asked } = source({ A: day({ price: 111, high: 111 }) });
  const { met, failed } = await checkAlerts([alert()], from, NOW);
  assert.deepEqual(met.map(({ at, price, level }) => ({ at, price, level })), [{ at: NOW, price: 111, level: 110 }]);
  assert.deepEqual([failed, asked.minutes], [[], 0]);
});

test("a level touched between two checks counts, above and below", async () => {
  const touched = source({ A: day({ high: 111 }) }, [minute("12:10", 105), minute("12:11", 111), minute("12:12", 112)]);
  const found = await checkAlerts([alert()], touched.from, NOW);
  assert.deepEqual(found.met.map((m) => [m.at, m.price]), [[clock("12:11"), 111]]);
  const below = source({ A: day({ low: 94 }) }, [minute("12:11", 96, 94)]);
  assert.equal((await checkAlerts([alert({ above: false, target: 95 })], below.from, NOW)).met[0]?.price, 94);
});

test("a high from before the alert was set doesn't count, nor a last trade from before", async () => {
  const high = source({ A: day({ high: 111 }) }, [minute("10:15", 111), minute("11:20", 105)]);
  assert.deepEqual(await checkAlerts([alert()], high.from, NOW), { met: [], failed: [], unknown: [] });
  const old = source({ A: day({ price: 111, high: 111, at: clock("10:50") }) });
  assert.deepEqual((await checkAlerts([alert()], old.from, NOW)).met, []);
});

test("an average's level is where today's price would cross it", () => {
  assert.equal(levelOf(alert({ kind: "sma50" }), known(), day()), 105);
  // With 105 as today's price, the mean of 50 is 105 as well.
  assert.equal((49 * 105 + 105) / 50, 105);
  assert.equal(levelOf(alert({ kind: "sma200" }), known({ day: "2026-12-18" }), day()), null, "a day is missing");
});

test("a split overnight puts the level on today's shares, once", () => {
  const set = alert({ since: clock("11:00", "2026-12-21") });
  const now = day({ price: 10.4, previousClose: 10 }), split = { date: "2026-12-22", ratio: 10 };
  assert.equal(levelOf(set, known(), now), 11, "not in the closes yet");
  assert.equal(levelOf(set, known({ close: 10, splits: [split] }), now), 11, "in them already");
  assert.equal(levelOf(set, known({ splits: [split] }), now), 11, "listed, but not in the closes");
  assert.equal(levelOf(alert({ kind: "sma50" }), known(), now), 10.5);
  assert.equal(levelOf(alert(), known({ close: 10, splits: [split] }), now), 110, "set today, on today's shares");
});

test("nothing is asked for on a day without trading or before it begins", async () => {
  const { from, asked } = source({ A: day({ price: 111 }) });
  for (const now of [clock("12:30", "2026-12-25"), clock("12:30", "2026-12-26"), clock("09:00")]) {
    assert.deepEqual(await checkAlerts([alert({ since: 0 })], from, now), { met: [], failed: [], unknown: [] });
  }
  assert.equal(asked.days, 0);
});

test("a stock that hasn't traded today isn't met by yesterday's price", async () => {
  const { from } = source({ A: day({ price: 111, high: 111, at: clock("15:59", "2026-12-21") }) });
  assert.deepEqual(await checkAlerts([alert({ since: 0 })], from, NOW), { met: [], failed: [], unknown: [] });
});

test("an alert that couldn't be checked is said to be", async () => {
  const set = alert();
  assert.deepEqual((await checkAlerts([set], source(null).from, NOW)).failed, [set]);
  assert.deepEqual((await checkAlerts([set], source({ A: day({ high: 111 }) }, null).from, NOW)).failed, [set]);
  const average = alert({ kind: "sma50" });
  assert.deepEqual((await checkAlerts([average], source({ A: day() }, [], known({ day: "2026-12-18" })).from, NOW)).failed, [average]);
});

test("an average that a young stock doesn't have yet is no failure", async () => {
  const average = alert({ kind: "sma200" }), young = source({ A: day() }, [], known({ mean199: null }));
  assert.deepEqual(await checkAlerts([average], young.from, NOW), { met: [], failed: [], unknown: [average] });
});

test("each stock is asked for once, 20 in a request", async () => {
  const { from, asked } = source({});
  const all = Array.from({ length: 45 }, (_, i) => alert({ symbol: `S${i}` }));
  await checkAlerts([...all, ...all], from, NOW);
  assert.equal(asked.days, 3);
});

test("with more to look at than fit, each has its turn", () => {
  const all = Array.from({ length: 23 }, (_, i) => i), seen = new Set<number>();
  for (let i = 0; i < 3; i++) for (const x of turn(all, 10, NOW + i * 60_000)) seen.add(x);
  assert.equal(seen.size, 23);
});
