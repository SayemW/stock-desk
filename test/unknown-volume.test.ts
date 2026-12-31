// A day whose volume Yahoo has lost, 0 with a range, moves no figure as if nothing had been traded on it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { findBases } from "../src/shared/bases.ts";
import { fullDayValues, daysBefore } from "../src/shared/full-day.ts";
import { fullDay, pack } from "../src/shared/measures.ts";
import { volumePressure } from "../src/shared/pressure.ts";
import { judge } from "../src/shared/report-builder.ts";
import { onDays, ranksOn } from "../src/shared/strength.ts";
import type { Bar } from "../src/shared/types.ts";
import { aggregate, averageVolume } from "../src/shared/series.ts";
import { readBars, shortBars } from "../src/shared/files.ts";
import { canBe } from "../src/shared/kept.ts";
import { hasVolume, NOT_KNOWN, wholeShares } from "../src/shared/volume.ts";

/** Days that rise and fall by turns, always the same numbers, with a volume of about a million. */
function days(count: number): Bar[] {
  let close = 50, seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, (_, i) => {
    const open = close;
    close *= 1 + (next() - 0.49) / 25;
    const time = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
    return { time, open, high: Math.max(open, close) * 1.01, low: Math.min(open, close) * 0.99, close, volume: Math.round(8e5 + 4e5 * next()) };
  });
}
const whole = days(400), last = whole.length - 1;
/** The same with the volume of the day so many before the latest lost. */
const lacking = (back: number, bars = whole): Bar[] => bars.with(-1 - back, { ...bars.at(-1 - back)!, volume: 0 });
const near = (one: unknown, other: unknown, most: number, what: string) => assert.ok(Math.abs(Number(one) / Number(other) - 1) < most, `${what}: ${String(one)} and ${String(other)}`);
const figures = (bars: Bar[]) => { const s = pack(bars), full = fullDay(s); return fullDayValues(daysBefore(s, full - 1), { ...bars.at(-1)! }); };

test("0 with a range isn't known; on a flat day nobody traded", () => {
  assert.deepEqual([{ volume: 0, high: 2, low: 1 }, { volume: 0, high: 1, low: 1 }, { volume: 5, high: 2, low: 1 }].map(hasVolume), [false, true, true]);
});

test("averages of 50 days are those of the days that are known", () => {
  const right = figures(whole);
  for (const back of [1, 20, 49, 50]) {
    const found = figures(lacking(back)), known = whole.slice(-50).filter((_, i) => i !== 49 - back);
    near(found.avgVolume, known.reduce((sum, b) => sum + b.volume, 0) / known.length, 5e-4, `average, ${back} back`);
    for (const id of ["avgVolume", "dollarVolume"]) near(found[id], right[id], 0.01, `${id}, ${back} back`);
    near(found.upDownVolume, right.upDownVolume, 0.06, `up and down, ${back} back`);
    const before = whole.slice(-51, -1).filter((_, i) => i !== 50 - back);
    near(100 + Number(found.volumeVsAverage), (100 * whole[last]!.volume * before.length) / before.reduce((sum, b) => sum + b.volume, 0), 1e-9, `against the average, ${back} back`);
  }
  assert.equal(figures(lacking(60)).avgVolume, right.avgVolume);
});

test("the day itself has no volume, and none against its average", () => {
  const found = figures(lacking(0)), known = whole.slice(-50, -1);
  assert.deepEqual([found.volume, found.volumeVsAverage], [null, null]);
  near(found.avgVolume, known.reduce((sum, b) => sum + b.volume, 0) / 49, 1e-9, "the average is that of the others");
  assert.ok(Number(found.upDownVolume) > 0);
});

test("a stock that didn't trade for a day keeps that 0 in its average", () => {
  const flat = whole.with(-10, { ...whole.at(-10)!, volume: 0, high: 5, low: 5 });
  near(figures(flat).avgVolume, whole.slice(-50).reduce((sum, b, i) => sum + (i === 40 ? 0 : b.volume), 0) / 50, 1e-9, "average");
});

test("buying and selling pressure takes the day by its prices, as on a usual volume", () => {
  const right = volumePressure(whole)!.score;
  for (const back of [0, 1, 5]) assert.ok(Math.abs(volumePressure(lacking(back))!.score - right) < 0.1, `${back} back`);
  assert.equal(volumePressure(whole.map((b) => ({ ...b, volume: 0 }))), null);
});

test("what is traded in a day, for the ranking and the reports, is that of the known days", () => {
  const at = new Map(whole.map((b, i) => [b.time, i])), bar = { open: 10, high: 10.1, low: 9.9, close: 10 };
  // Just enough: a day counted as 0 would leave it out.
  const least = whole.map(({ time }) => ({ ...bar, time, volume: 100_000 }));
  const ranked = (bars: Bar[], shares = 0) => ranksOn(onDays(bars, at)!, last, shares);
  assert.equal(ranked(lacking(3, least)), ranked(least));
  assert.equal(judge("A", "A", lacking(3, least)) === null, judge("A", "A", least) === null);
  assert.ok(Number.isNaN(onDays(lacking(3), at)!.volume[last - 3]));
});

test("a breakout's volume isn't known on such a day, and one before it doesn't make it heavier", () => {
  const found = findBases(whole).filter((b) => b.volumeRatio !== null);
  for (const base of found) {
    const on = whole.findIndex((b) => b.time === base.end), back = last - on;
    const ratio = (bars: Bar[]) => findBases(bars).find((b) => b.end === base.end)!.volumeRatio;
    assert.equal(ratio(lacking(back)), null);
    near(ratio(lacking(back + 5)), base.volumeRatio, 0.02, base.end);
  }
});

test("said outright, it counts the same as 0 with a range, and on a flat day as well", () => {
  const told = (bars: Bar[], back: number) => bars.with(-1 - back, { ...bars.at(-1 - back)!, volume: NOT_KNOWN });
  for (const back of [0, 1, 20, 49, 50]) {
    const one = told(whole, back), other = lacking(back);
    assert.deepEqual(figures(one), figures(other), `${back} back`);
    assert.deepEqual(volumePressure(one), volumePressure(other));
    assert.deepEqual(findBases(one), findBases(other));
    assert.deepEqual(averageVolume(one, 50), averageVolume(other, 50));
    assert.deepEqual(onDays(one, new Map(whole.map((b, i) => [b.time, i]))), onDays(other, new Map(whole.map((b, i) => [b.time, i]))));
  }
  const flat = whole.with(-1, { ...whole[last]!, high: 5, low: 5, open: 5, close: 5, volume: NOT_KNOWN }), found = figures(flat);
  assert.deepEqual([found.volume, found.volumeVsAverage], [null, null]);
  assert.equal(hasVolume(aggregate(flat, "W").at(-1)!), false);
  assert.equal(readBars(shortBars(flat)).at(-1)!.volume, NOT_KNOWN, "the files keep it");
  assert.ok(canBe(flat.at(-1)!), "so does the kept history");
});

test("a split doesn't make a number of it", () => {
  for (const ratio of [0.05, 0.5, 1, 4, 20]) assert.equal(wholeShares(NOT_KNOWN * ratio), NOT_KNOWN);
  assert.deepEqual([wholeShares(0), wholeShares(10.4)], [0, 10]);
});
