import assert from "node:assert/strict";
import { test } from "node:test";
import { added, adr, atr, AVERAGES, bands, canAdd, canDraw, ema, fitting, formOf, found, isFound, isKnown, KIND_NAMES, kindOf, labelOf, linesOf, loadMore, macd, MOST, rsi, titleOf, USUAL, usual } from "../src/shared/indicators.ts";
import { barsOf, keptForm, READY, readIndicators, type Indicator } from "../src/shared/lines.ts";
import { dailyRange } from "../src/shared/series.ts";

const rounded = (values: (number | null)[], digits = 2) => values.map((v) => v && Number(v.toFixed(digits)));

test("an exponential average starts at the plain mean and moves by 2 / (length + 1)", () => {
  assert.deepEqual(ema([1, 2, 3, 7, 5], 3), [null, null, 2, 4.5, 4.75]);
  assert.deepEqual(ema([null, 1, 2, 3], 2), [null, null, 1.5, 2.5]);
});

test("RSI, worked out by hand over three bars", () => {
  // Moves +1, -1, +3: rises (1+0+3)/3, falls 1/3. Then -2: rises 4/3*2/3, falls (1/3*2+2)/3.
  assert.deepEqual(rounded(rsi([10, 11, 10, 13, 11], 3)), [null, null, null, 80, 50]);
  assert.deepEqual(rsi([1, 2, 3], 2).at(-1), 100);
  assert.deepEqual(rsi([3, 2, 1], 2).at(-1), 0);
  assert.deepEqual(rsi([5, 5, 5], 2).at(-1), 50);
});

test("true range counts the gap from the close before", () => {
  const bars = [{ high: 10, low: 9, close: 9 }, { high: 12, low: 11, close: 11 }, { high: 11, low: 8, close: 10 }, { high: 10, low: 10, close: 10 }];
  assert.deepEqual(atr(bars, 2), [null, null, 3, 1.5]);
});

test("bands lie as far from the average as the closes vary", () => {
  const { over, middle, under } = bands([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
  assert.deepEqual([over.at(-1), middle.at(-1), under.at(-1), over[6]], [9, 5, 1, null]);
});

test("MACD is the fast average less the slow, whichever is given first", () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + i);
  const { line, signal, difference } = macd(closes, 12, 26, 9);
  // On a straight line an average trails by (length - 1) / 2 bars.
  assert.deepEqual(rounded([line[24]!, line[25]!, line.at(-1)!, signal[32]!, signal[33]!, difference.at(-1)!]), [null, 7, 7, null, 7, 0]);
  assert.deepEqual(macd(closes, 26, 12, 9), { line, signal, difference });
});

test("as many as fit are chosen, each in a colour of its own", () => {
  let chosen: Indicator[] = [];
  for (const kind of ["rsi", "macd", "atr", "rsi", "ema"] as const) chosen = added(chosen, kind);
  assert.deepEqual(chosen.map((i) => labelOf(i)), ["RSI 14", "MACD 12/26/9", "ATR 14", "EMA 21"]);
  assert.equal(canAdd(chosen, "rsi"), false);
  chosen = added(added(added(chosen.slice(1), "bands"), "sma"), "sma");
  assert.deepEqual(chosen.map((i) => i.color), [1, 2, 3, 0, 4, 5]);
  for (const ready of READY) chosen.push(ready);
  while (canAdd(chosen, "sma")) chosen = added(chosen, "sma");
  assert.deepEqual([chosen.length, new Set(chosen.map((i) => i.color)).size], [MOST, MOST]);
});

const said = (chosen: readonly Indicator[]) => chosen.map((i) => titleOf(i));
const BOTH = ["50-day average", "200-day average"];

test("an old list gets the two averages, one from the menu has only what is in it", () => {
  const old = JSON.stringify([{ kind: "ema", values: [21], color: 3 }, { kind: "rsi", values: [14], color: 4 }]);
  assert.deepEqual(said(readIndicators(old)), [...BOTH, "Exponential average 21", "RSI 14"]);
  // Its colours were given out anew at each visit.
  assert.deepEqual(readIndicators(old).map((i) => [i.color, i.strip]), [[6, undefined], [7, undefined], [0, undefined], [1, true]]);
  for (const text of [null, "", "{", "3", "{}", "[]"]) assert.deepEqual(readIndicators(text), READY);
  const chosen: Indicator[] = [...added(added([READY[1]!], "adr"), "bands").with(0, { ...READY[1]!, values: [150, 2, 1], paint: "#123456", width: 2 })];
  assert.deepEqual(readIndicators(JSON.stringify(keptForm(chosen))), chosen);
  assert.deepEqual(readIndicators(JSON.stringify(keptForm([]))), []);
});

test("what isn't right in a kept list is left out", () => {
  const odd = [null, { kind: "x" }, { kind: "rsi" }, { kind: "rsi", values: ["9"] }, { kind: "ema", values: [40], paint: "red", width: 9, color: "1" }];
  assert.deepEqual(readIndicators(JSON.stringify([...keptForm([]), ...odd])), [{ kind: "ema", values: [40, 0, 0], color: 0 }]);
  // One with nothing to set stays, as a newer page may know it; one whose numbers don't fit isn't worked out.
  const lines = readIndicators(JSON.stringify([...keptForm([]), { kind: "newer", values: [], strip: true }, { kind: "rsi", values: [] }, { kind: "rsi", values: [9] }]));
  // As is a price that only a newer page offers.
  const newer: Indicator = { kind: "sma", values: [50, 9, 1], color: 6 };
  assert.deepEqual([isKnown(newer), titleOf(newer), labelOf(newer)], [false, "50-day average", "SMA 50"]);
  assert.deepEqual([lines.map((i) => i.kind), lines.map(isKnown)], [["newer", "rsi", "rsi"], [false, false, true]]);
  assert.deepEqual([fitting("sma", 0, 0), fitting("bands", 1, 2.3), fitting("sma", 0, NaN), fitting("sma", 9, 5), fitting("sma", 1, 9)], [2, 2.5, null, null, 5]);
});

test("an average that counts days is as long in weeks and months, and isn't drawn where it would be under four bars", () => {
  const over = (days: number) => (["D", "W", "M", ""] as const).map((timeframe) => barsOf({ ...READY[0]!, values: [days, 0, 1] }, timeframe));
  assert.deepEqual([over(50), over(200), over(21), over(3)], [[50, 10, null, 50], [200, 40, 10, null], [21, 4, null, 21], [3, null, null, 3]]);
  assert.equal(barsOf({ ...READY[0]!, values: [50, 0, 0] }, "M"), 50);
});

test("what a line is called has all that was set but how its length counts", () => {
  const one = (kind: Indicator["kind"], ...values: number[]): Indicator => ({ kind, values, color: 0 });
  const named = [one("ema", 21, 0, 1), one("sma", 20, 2, 0), one("adr", 21, 1), one("adr", 14, 0), one("bands", 20, 2)];
  assert.deepEqual(named.map((i) => titleOf(i)), ["Exponential average 21 days", "Simple average 20, high", "Average daily range 21, dollars", "Average daily range 14", "Bands 20 ± 2"]);
  assert.deepEqual(named.map((i) => labelOf(i, "W")), ["EMA 4", "SMA 20, high", "ADR 21, dollars", "ADR 14", "Bands 20 ± 2"]);
  assert.deepEqual([formOf(one("adr", 21, 0)), formOf(one("adr", 21, 1)).digits, formOf(one("rsi", 14)).digits, formOf(one("obv")).digits], [{ digits: 1, unit: "%" }, undefined, 1, "amount"]);
  assert.deepEqual([usual({ kind: "ema", color: 7 }), usual({ kind: "ema", color: 1 })], [READY[1], { kind: "ema", values: [21, 0, 0], color: 1 }]);
});

test("a kind is found by the words people know it by, the one of that name first", () => {
  assert.deepEqual(["bollinger", "moving average", "RSI", "macd", "relative strength", "adr", "stochastic", "obv", "psar"].map((query) => found(query)[0]), ["bands", "sma", "rsi", "macd", "rsi", "adr", "stochastic", "obv", "sar"]);
  assert.ok(["atr", "adr", "ulcer"].every((kind) => found("volatility").includes(kind as Indicator["kind"])));
  assert.deepEqual([found("nothing"), found(" "), found("average daily range")], [[], USUAL, ["adr"]]);
  assert.ok(isFound("200 moving", "sma", "200-day average") && !isFound("200", "sma"));
});

test("every average can be of another price and count days", async () => {
  await loadMore([{ kind: "hma", values: [20, 0, 0], color: 0 }]);
  const bars = Array.from({ length: 300 }, (_, i) => ({ time: "", open: i % 9 === 4 ? NaN : 20 + i % 6, high: 24 + i % 7, low: 9 + i % 5, close: 15 + i % 6, volume: 10 + i % 4 }));
  for (const kind of AVERAGES) {
    const line = (...values: number[]) => linesOf({ kind, values, color: 0 }, bars, "W")[0]!.values, last = (values: ReturnType<typeof line>) => values.at(-1)!;
    assert.ok(last(line(50, 2, 0)) > last(line(50, 0, 0)) && last(line(50, 0, 0)) > last(line(50, 3, 0)), kind);
    assert.deepEqual(line(50, 0, 1), line(10, 0, 0), kind);
    const opens = line(10, 1, 0);
    assert.ok(opens.length === 300 && opens.every((value, i) => i % 9 !== 4 || value === null) && Number.isFinite(opens[298]), kind);
  }
});

test("an average is of the price chosen, and passes over a bar without it", () => {
  const bars = [{ open: 1, high: 9, low: 1, close: 2 }, { open: NaN, high: 9, low: 3, close: 4 }, { open: 5, high: 9, low: 5, close: 7 }];
  const of = (price: number) => linesOf({ kind: "sma", values: [2, price, 0], color: 0 }, bars)[0]!.values;
  assert.deepEqual([of(0), of(1), of(3), of(4), of(5)], [[null, 3, 5.5], [null, null, 3], [null, 2, 4], [null, 5.5, 6.5], [null, (4 + 16 / 3) / 2, (16 / 3 + 7) / 2]]);
});

test("the average daily range is the figure at the top of the page, without a day that still trades", () => {
  const day = (i: number) => ({ time: `2026-01-${String(i).padStart(2, "0")}`, open: 20, high: 21 + (i % 5), low: 19 - (i % 3), close: 20 + (i % 4), volume: 1 });
  const full = Array.from({ length: 30 }, (_, i) => day(i + 1)), now = [...full, { ...day(31), high: 90, partial: true }];
  const last = (bars: typeof now) => adr(bars, 21, false).at(-1)!;
  assert.ok(Math.abs(last(full) - dailyRange(full)!) < 1e-9 && last(now) === last(full) && dailyRange(now) === dailyRange(full));
  // In weeks and within the day each bar has the value of the day it ends with, or of the last one before.
  const adrOf = { kind: "adr" as const, values: [21, 0], color: 0 }, days = now.map((bar) => bar.time), all = adr(now, 21, false);
  const at = (...wanted: string[]) => linesOf(adrOf, wanted.map(() => day(1)), "W", { days: now, dayOf: () => wanted })[0]!.values;
  assert.deepEqual(at("2025-12-31", days[24]!, days[29]!, days[30]!, "2026-02-03"), [null, all[24], all[29], last(full), last(full)]);
  // Within the day a day only counts from its last bar on: before that nobody knew its range.
  assert.deepEqual(at(days[24]!, days[24]!, days[24]!, days[25]!, days[25]!), [all[23], all[23], all[24], all[24], all[25]]);
  // By hand: 3 and 5 dollars, of closes of 20 and 25.
  const two = [{ high: 1, low: 1, close: 20 }, { high: 22, low: 19, close: 25 }, { high: 24, low: 20, close: 21 }];
  assert.deepEqual([adr(two, 2, true), adr(two, 2, false)], [[null, null, 4], [null, null, 17.5]]);
  assert.deepEqual([adr([], 2, true), adr([{ high: 1, low: 1, close: 1, partial: true }], 2, true)], [[], [null]]);
});

test("every kind draws a value for the latest bar, and none before its file has come", async () => {
  const bars = Array.from({ length: 200 }, (_, i) => ({ time: "2026-01-01", open: 10 + i % 4, high: 12 + i % 7, low: 9 + i % 5, close: 10 + i % 6, volume: 100 + i % 11 }));
  for (const kind of KIND_NAMES) {
    const one = added([], kind)[0]!;
    await loadMore([one]);
    assert.ok(canDraw(one) && one.strip === (kindOf(kind)!.pane || undefined), kind);
    const lines = linesOf(one, bars, "", { days: bars, dayOf: () => bars.map((bar) => bar.time) });
    assert.ok(lines.length > 0, kind);
    for (const { values } of lines) assert.ok(values.length === 200, kind);
    assert.ok(lines.some(({ values }) => Number.isFinite(values.at(-1))), kind);
    assert.ok(readIndicators(JSON.stringify(keptForm([one]))).every((again) => labelOf(again) === labelOf(one) && isKnown(again)), kind);
  }
  assert.deepEqual(linesOf(added([], "vwap")[0]!, bars, "W"), []);
});
