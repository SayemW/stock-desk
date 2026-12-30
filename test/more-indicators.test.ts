// The chart's further indicators against numbers from elsewhere, for made-up bars (indicator-numbers.json, every fourth bar): `talib` is
// TA-Lib 0.8.4, `other` the standard ones of lightweight-charts-indicators 0.30.0, for what TA-Lib doesn't have, and
// `pandas` is pandas-ta-classic 0.9.0, for what neither has. A new version of the library has to pass.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { moreLines } from "../src/shared/more-indicators.ts";
import { MORE_KINDS, type MoreKind, type MoreName } from "../src/shared/more-kinds.ts";
import type { Bar } from "../src/shared/types.ts";
import { threeDigits } from "../src/web/other-lines.ts";

type Numbers = Record<string, [from: number, ...values: number[]]>;
const made = JSON.parse(readFileSync("test/indicator-numbers.json", "utf8")) as { bars: [number, number, number, number, number][]; talib: Numbers; other: Numbers; pandas: Numbers };
const BARS: Bar[] = made.bars.map(([open, high, low, close, volume], i) => ({ time: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), open, high, low, close, volume }));
const NAMES = Object.keys(MORE_KINDS) as MoreName[], KINDS: Record<MoreName, MoreKind> = MORE_KINDS;
const usual = (name: MoreName) => KINDS[name].inputs.map((i) => i.start);
const DAYS = BARS.map((_, i) => String(Math.floor(i / 20)));
const lines = (name: MoreName, bars = BARS, values = usual(name)) => moreLines(name, bars, values, DAYS);

/** Those that take another first value, by the bar from which on that has faded: a mean of averages has no agreed beginning. */
const FADED: Partial<Record<MoreName, number>> = { keltner: 100, pmo: 140, sar: 10, vidya: 90, mcginley: 90, superSmoother: 20, schaff: 110, klinger: 120, laguerre: 30 };
/** They begin elsewhere: here all lines of one begin together, or the first bar without a move has no value. */
const BEGINS = new Set<MoreName>(["kama", "stochRsi", "obv", "ichimoku", "chandeKroll", "alligator", "pmo", "vigor", "williamsAd", "kdj", "smi", "klinger", "laguerre", "mama"]);

for (const source of ["talib", "other", "pandas"] as const) test(`the numbers are those of ${{ talib: "TA-Lib", other: "a second library", pandas: "a third" }[source]}`, () => {
  for (const [key, [from, ...expected]] of Object.entries(made[source])) {
    const at = key.indexOf("."), name = (at < 0 ? key : key.slice(0, at)) as MoreName, line = lines(name).find((l) => l.name === (at < 0 ? "" : key.slice(at + 1)))!;
    const begins = line.values.findIndex((v) => v !== null), span = Math.max(...expected) - Math.min(...expected);
    if (!BEGINS.has(name)) assert.equal(begins, from, `${key} begins`);
    // On-balance volume counts from any bar on: here from the second.
    const shift = name === "obv" ? made.bars[0]![4] : 0;
    let held = 0;
    expected.forEach((value, i) => {
      const bar = from + 4 * i, ours = line.values[bar];
      if (ours == null || bar < (FADED[name] ?? 0)) return;
      held++;
      assert.ok(Math.abs(ours + shift - value) < (FADED[name] ? 1e-4 : 3e-6) * span, `${key} at bar ${bar}: ${ours}, not ${value}`);
    });
    assert.ok(held >= 5, `${key}: only ${held} held`);
  }
});

test("each has a second source, but VWAP and the rating by hand: the sum of one session's trades, and the mean of two values of the ADX", () => {
  const has = new Set([...Object.keys(made.talib), ...Object.keys(made.other), ...Object.keys(made.pandas)].map((key) => key.split(".")[0]));
  assert.deepEqual(NAMES.filter((name) => !has.has(name)), ["vwap", "adxr"]);
  const values = lines("vwap")[0]!.values as number[], day = BARS.slice(40, 53), worth = (b: Bar) => ((b.high + b.low + b.close) / 3) * b.volume;
  assert.ok(Math.abs(values[52]! - day.reduce((sum, b) => sum + worth(b), 0) / day.reduce((sum, b) => sum + b.volume, 0)) < 1e-9);
  assert.ok(Math.abs(values[40]! - (BARS[40]!.high + BARS[40]!.low + BARS[40]!.close) / 3) < 1e-9, "anew each session");
  // TA-Lib's lies as far back, but counts where a bar goes as far beyond on both sides.
  const strength = lines("adx")[0]!.values, rating = lines("adxr")[0]!.values;
  assert.deepEqual([rating[39], rating[40], rating[159]], [null, (strength[40]! + strength[27]!) / 2, (strength[159]! + strength[146]!) / 2]);
});

test("no value goes by a later bar, so a past day shows what was known then", () => {
  for (const name of NAMES) for (const end of [59, 104, 131]) {
    assert.deepEqual(lines(name, BARS.slice(0, end)).map((l) => l.values), lines(name).map((l) => l.values.slice(0, end)), name);
  }
});

test("a bar whose volume or open isn't known has no value, and the others go on without it", () => {
  const without = BARS.with(100, { ...BARS[100]!, volume: -1 }), rest = BARS.toSpliced(100, 1);
  for (const name of NAMES.filter((n) => KINDS[n].needs === "volume" && n !== "vwap")) {
    lines(name, without).forEach(({ values }, i) => assert.deepEqual([values[100], values.toSpliced(100, 1)], [null, lines(name, rest)[i]!.values], name));
  }
  for (const open of [NaN, 0]) assert.equal(lines("balance", BARS.with(100, { ...BARS[100]!, open }))[0]!.values[100], null);
  assert.notEqual(lines("rma", without)[0]!.values[100], null);
});

test("every number is one, with the smallest and the largest settings, on few bars and where nothing moves", () => {
  const still = BARS.map((b) => ({ ...b, open: 5, high: 5, low: 5, close: 5, volume: 0 }));
  for (const name of NAMES) for (const values of [usual(name), KINDS[name].inputs.map((i) => i.min), KINDS[name].inputs.map((i) => i.max)]) {
    for (const bars of [BARS, still, [], BARS.slice(0, 1), BARS.slice(0, 3)]) for (const line of lines(name, bars, values)) {
      assert.equal(line.values.length, bars.length);
      assert.ok(line.values.every((v) => v === null || Number.isFinite(v)), `${name} ${values.join("/")}`);
    }
  }
});

test("after a day that falls or jumps far each value is a number within its scale, and McGinley's stays by the price", () => {
  for (const by of [0.05, 0.3, 0.4, 0.7, 3, 20]) {
    const bars = BARS.map((b, i) => (i < 100 ? b : { ...b, open: b.open * by, high: b.high * by, low: b.low * by, close: b.close * by }));
    for (const name of NAMES) for (const values of [usual(name), KINDS[name].inputs.map((i) => i.min)]) {
      const [low, high] = KINDS[name].scale ?? [-Infinity, Infinity];
      for (const line of lines(name, bars, values)) assert.ok(line.values.every((v) => v === null || (Number.isFinite(v) && v > low - 1e-6 && v < high + 1e-6)), `${name} ${values.join("/")} at ${by}`);
    }
    if (by < 1) assert.ok(Math.abs(lines("mcginley", bars)[0]!.values.at(-1)! / bars.at(-1)!.close - 1) < 0.15, `McGinley at ${by}`);
  }
});

test("as far beyond the bar before on both sides counts for neither, also where 10.3 less 10.1 isn't quite 0.2", () => {
  const day = (high: number, low: number): Bar => ({ time: "", open: low, high, low, close: low, volume: 1 });
  const both = Array.from({ length: 6 }, (_, i) => day(10.1 + 0.2 * i, 9.9 - 0.2 * i));
  assert.deepEqual(moreLines("adx", both, [2]).map((l) => l.values.at(-1)), [0, 0, 0]);
});

test("another way to average has its length as the only setting and looks at the closes alone", () => {
  const averages = NAMES.filter((name) => KINDS[name].average), other = BARS.map((b) => (b.volume ? { ...b, open: 1, high: 90, low: 1 } : b));
  assert.equal(averages.length, 14);
  for (const name of averages) {
    assert.deepEqual(KINDS[name].inputs.map((i) => i.name), ["Bars"], name);
    assert.deepEqual(lines(name, other), lines(name), name);
  }
});

test("each strip's numbers have decimals enough to tell its bars apart, on a calm stock too, and none is written as a price of millions", () => {
  for (const name of NAMES.filter((n) => KINDS[n].pane)) {
    const { digits = 2 } = KINDS[name], values = lines(name)[0]!.values.filter((v) => v !== null), largest = Math.max(...values.map(Math.abs));
    assert.equal(digits === "amount", largest > 1e4, `${name}: ${largest}`);
    if (typeof digits === "number") assert.ok(Math.max(...values) - Math.min(...values) > 20 * 10 ** -digits, `${name}: ${digits} decimals`);
  }
  // What is a thousand times as large in one stock as in another: thinly traded, usual, and at the largest.
  assert.deepEqual([17_240_123, -64.5494, 6.197, 0.0714, 0.00000619, 0].map(threeDigits), ["17.2M", "-64.5", "6.20", "0.0714", "0.000006", "0"]);
  const calm = Array.from({ length: 130 }, (_, i) => ({ ...BARS[i]!, close: 50 + 0.4 * Math.sin(i / 5) + 0.01 * i }));
  for (const name of ["gravity", "trix"] as const) {
    const shown = new Set(lines(name, calm)[0]!.values.map((v) => v?.toFixed(KINDS[name].digits as number)));
    assert.ok(shown.size > 20, `${name}: ${shown.size} different numbers`);
  }
});

test("the search finds them by the words people use", () => {
  const found = (query: string) => NAMES.filter((n) => query.toLowerCase().split(" ").every((word) => `${KINDS[n].name} ${KINDS[n].short} ${KINDS[n].also ?? ""}`.toLowerCase().includes(word)));
  assert.ok(NAMES.filter((name) => KINDS[name].average).every((name) => found("moving").includes(name)));
  assert.deepEqual([found("bollinger"), found("dmi"), found("bull power"), found("moving average hull")], [["bandwidth", "percentB"], ["adx"], ["elderRay"], ["hma"]]);
  assert.ok(["natr", "trueRange", "bandwidth", "deviation"].every((name) => found("volatility").includes(name as MoreName)));
});

test("the names and settings come without what works them out", async () => {
  const { metafile, outputFiles: [file] } = await build({ entryPoints: ["src/shared/more-kinds.ts"], bundle: true, minify: true, format: "esm", write: false, metafile: true });
  assert.deepEqual(Object.keys(metafile.inputs), ["src/shared/more-kinds.ts"]);
  assert.ok(file!.contents.length < 12_000, `${file!.contents.length} bytes`);
});

test("the library's license goes with it, and it stays small", async () => {
  const { outputFiles: [file] } = await build({ entryPoints: ["src/shared/more-indicators.ts"], bundle: true, minify: true, format: "esm", write: false });
  assert.match(file!.text, /Copyright \(c\) 2020 Benny Neugebauer[^]*WITHOUT WARRANTY OF ANY KIND/);
  assert.ok(file!.contents.length < 80_000, `${file!.contents.length} bytes`);
});
