import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar, History, Split } from "../src/shared/types.ts";
import { NOT_KNOWN } from "../src/shared/volume.ts";

const { download, keptPrices } = await import("../src/server/bulk.ts");
const { allFound, foundSplits, judgeJump, openOn, takeFound } = await import("../src/server/found-splits.ts");
const { recentHistory, repaired } = await import("../src/server/yahoo.ts");

const EVENING = Date.parse("2026-12-22T22:17:00Z");
const bar = (time: string, price: number, volume: number): Bar => ({ time, open: price, high: price, low: price, close: price, volume });
const history = (symbol: string, bars: Bar[], splits: Split[] = []): History => ({ symbol, bars, splits, firstTradeDate: null, fetchedAt: "" });
const old = [bar("2026-12-17", 0.1, 90_000), bar("2026-12-18", 0.1, 90_000), bar("2026-12-21", 0.1, 90_000)];

/** Looks once, and says how often Yahoo was asked. */
async function look(raw: History, close: number | null, now = EVENING, volume: number | null = null) {
  let asked = 0;
  await judgeJump(raw, async () => (asked++, close === null ? null : { close, volume }), now);
  return asked;
}

test("a split found on its first day keeps the days before it, also on later days", async () => {
  const raw = history("ZB", [...old, bar("2026-12-22", 2.8, 3000)]);
  assert.equal(repaired(raw).bars.length, 1);
  assert.equal(await look(raw, 3), 1);
  assert.deepEqual(foundSplits("ZB").map((s) => [s.date, Math.round(1 / s.ratio)]), [["2026-12-22", 30]]);
  const next = repaired(history("ZB", [...raw.bars, bar("2026-12-23", 2.9, 3000)]));
  assert.deepEqual(next.bars.map((b) => b.close), [3, 3, 3, 2.8, 2.9]);
  assert.deepEqual(next.splits.map((s) => s.date), ["2026-12-22"]);
  // Once Yahoo has the prices right they stay as they are.
  const right = [...old.map((b) => ({ ...b, open: 3, high: 3, low: 3, close: 3 })), raw.bars.at(-1)!];
  assert.deepEqual(repaired(history("ZB", right)).bars, right);
});

/** The closes that are left of a stock's prices after Yahoo said `close` of the day before. */
async function left(raw: History, close: number | null, now = EVENING) {
  await look(raw, close, now);
  return repaired(raw).bars.map((b) => b.close);
}

test("any ratio of a reverse split will do, on whatever the stock does that day", async () => {
  // As FRGT, 1000 for 266, and as AATD, 1 for 30 with more than twice the price at the open. Neither with little volume.
  assert.deepEqual((await left(history("FR", [...old, bar("2026-12-22", 0.41, 5_000_000)]), 0.3759)).map((x) => Math.round(x * 1000) / 1000), [0.376, 0.376, 0.376, 0.41]);
  assert.equal((await left(history("AT", [...old, { ...bar("2026-12-22", 3.3, 80_000), open: 7 }]), 3)).length, 4);
  assert.deepEqual([foundSplits("AT")[0]!.jump, Math.round(1 / foundSplits("AT")[0]!.ratio)], [70, 30]);
  // A split the other way, which Yahoo hasn't listed.
  assert.deepEqual(await left(history("TW", [...old, bar("2026-12-22", 0.051, 200_000)]), 0.05), [0.05, 0.05, 0.05, 0.051]);
});

test("a real move keeps its prices, a jump that nothing explains leaves out the days before it", async () => {
  const up = bar("2026-12-22", 0.35, 9_000_000), down = bar("2026-12-22", 0.03, 9_000_000);
  assert.equal((await left(history("UP", [...old, up]), 0.1002)).length, 4, "a takeover");
  assert.equal((await left(history("DN", [...old, down]), 0.1)).length, 4, "a trial that failed");
  assert.deepEqual([openOn("2026-12-22"), foundSplits("UP"), foundSplits("DN")], [[], [], []]);
  assert.deepEqual(await left(history("CALM", [...old, { ...up, volume: 60_000 }]), 0.1), [0.35], "confirmed, but without trades to match");
  assert.deepEqual(await left(history("NONE", [...old, up]), null), [0.35], "no answer");
  assert.deepEqual(await left(history("ODD", [...old, down]), 0.041), [0.03], "neither the close nor a split");
  assert.deepEqual(await left(history("GAP", [...old.slice(0, -1), up]), 0.3), [0.35], "a day is missing before it");
  assert.deepEqual(openOn("2026-12-22"), ["CALM", "GAP", "NONE", "ODD"]);
  assert.equal((await left(history("NONE", [...old, up]), 0.1)).length, 4, "the answer came later");
});

test("where the day's volume isn't known, the least there is of it tells a real rise", async () => {
  const up = { ...bar("2026-12-22", 0.35, NOT_KNOWN), low: 0.3 };
  for (const [symbol, least, days] of [["MUCH", 7_000_000, 4], ["FEW", 60_000, 1], ["NOTSAID", null, 1]] as const) {
    const raw = history(symbol, [...old, up]);
    await look(raw, 0.1, EVENING, least);
    assert.equal(repaired(raw).bars.length, days, symbol);
  }
});

test("without an answer, as once trading has begun, what was found before holds", async () => {
  const up = history("UP", [...old, bar("2026-12-22", 0.35, 9_000_000)]), fr = history("FR", [...old, bar("2026-12-22", 0.41, 5_000_000)]);
  for (const raw of [up, fr]) assert.equal((await left(raw, null)).length, 4, raw.symbol);
  assert.equal((await left(history("CALM", [...old, bar("2026-12-22", 0.35, 60_000)]), null)).length, 1);
  assert.equal(allFound().open.find((o) => o.symbol === "CALM")!.until, "2026-12-29");
  // On another computer too, by way of the release.
  takeFound({ open: [{ symbol: "REAL", date: "2026-12-22", jump: 3.5, until: "" }] });
  assert.equal((await left(history("REAL", [...old, bar("2026-12-22", 0.35, 9_000_000)]), null)).length, 4);
  assert.ok(!openOn("2026-12-22").includes("REAL"));
  // The next releases have no more use for a real move of long ago.
  takeFound({ open: [{ symbol: "LONGAGO", date: "2026-12-01", jump: 3.5, until: "" }] });
  assert.deepEqual(["REAL", "LONGAGO"].map((s) => allFound().open.some((o) => o.symbol === s)), [true, false]);
});

test("an unexplained jump stays so until Yahoo has the split, or has kept to its price for a week", async () => {
  const jump = { ...bar("2026-12-22", 0.35, 60_000) }, later = (symbol: string, day: string) => repaired(history(symbol, [...old, jump, bar(day, 0.36, 60_000)])).bars.length;
  await look(history("WK", [...old, jump]), 0.1);
  await look(history("EV", [...old, jump]), 0.17);
  await look(history("NA", [...old, jump]), null);
  assert.deepEqual([later("WK", "2026-12-23"), later("EV", "2026-12-23"), later("NA", "2026-12-23")], [2, 2, 2]);
  assert.deepEqual([later("WK", "2026-12-30"), later("EV", "2026-12-30"), later("NA", "2026-12-30")], [5, 2, 5], "0.17 is neither the close nor a split");
  // Yahoo has put the older prices on the new count.
  assert.equal(repaired(history("WK", [...old.map((b) => ({ ...b, open: 0.3, high: 0.3, low: 0.3, close: 0.3 })), jump])).bars.length, 4);
});

test("what one computer found goes to another with the release", async () => {
  const found = allFound(), row = found.open.find((o) => o.symbol === "CALM")!;
  takeFound({ splits: [{ symbol: "SENT", date: "2026-12-22", ratio: 1 / 30, jump: 28 }], open: [{ ...row, symbol: "SENTO" }, { ...row, symbol: "BAD", date: "yesterday" }] });
  assert.equal(repaired(history("SENT", [...old, bar("2026-12-22", 2.8, 3000)])).bars.length, 4);
  assert.deepEqual(repaired(history("SENTO", [...old, bar("2026-12-22", 0.35, 60_000)])).bars.length, 1);
  assert.ok(!openOn("yesterday").length);
  takeFound(undefined);
});

test("nobody is asked where the answer would be of no use", async () => {
  const last = bar("2026-12-22", 2.8, 3000), raw = history("NO", [...old, last]);
  // A day still trading, and the evening of the day after. Before trading begins again the answer is still there.
  assert.equal(await look(history("NO", [...old, { ...last, partial: true }]), 3), 0);
  assert.equal(await look(raw, 3, EVENING + 86_400_000), 0);
  assert.deepEqual(foundSplits("NO"), []);
  assert.equal(await look(raw, 3, Date.parse("2026-12-23T10:00:00Z")), 1);
});

test("a download asks for the close before only where the price jumped", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: EVENING });
  const urls: string[] = [];
  const chart = (bars: Bar[], chartPreviousClose: number) => {
    if (!bars.length) return { chart: { result: [{ meta: { exchangeTimezoneName: "America/New_York" }, indicators: { quote: [{}] } }] } };
    const quote = { open: bars.map((b) => b.open), high: bars.map((b) => b.high), low: bars.map((b) => b.low), close: bars.map((b) => b.close), volume: bars.map((b) => b.volume) };
    return { chart: { result: [{ meta: { exchangeTimezoneName: "America/New_York", chartPreviousClose }, timestamp: bars.map((b) => Date.parse(`${b.time}T14:30:00Z`) / 1000), indicators: { quote: [quote] } }] } };
  };
  const stocks: Record<string, Bar[]> = { CUT: [...old, bar("2026-12-22", 2.8, 3000)], CALM: [...old, bar("2026-12-22", 0.11, 90_000)], EMPTY: [...old, bar("2026-12-22", 2.8, 3000)] };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    const bars = stocks[/chart\/(\w+)/.exec(url)![1]!]!;
    return Response.json(url.includes("range=1d&") ? chart(url.includes("EMPTY") ? [] : bars.slice(-1), 3) : chart(bars, 0.1));
  });
  assert.deepEqual((await recentHistory("CUT")).bars.map((b) => b.close), [3, 3, 3, 2.8]);
  assert.equal((await recentHistory("CALM")).bars.length, 4);
  assert.deepEqual(urls.map((u) => /(\w+)\?range=(\w+)/.exec(u)!.slice(1).join(" ")), ["CUT 5y", "CUT 1d", "CALM 5y"]);
  // An empty answer to that question costs the stock no more than its older days.
  await download(["EMPTY"], recentHistory);
  assert.deepEqual(keptPrices("EMPTY")?.bars.map((b) => b.close), [2.8]);
});

/** Closes by the cent, no two alike. */
const cents = (dollars: number) => Array.from({ length: 12 }, (_, i) => dollars + ((i * 7) % 12) / 100);
const DAYS_BEFORE = Array.from({ length: 12 }, (_, i) => `2026-12-${String(i + 7).padStart(2, "0")}`);
/** Days up to the 21st with these closes, and then the 22nd. */
const upTo = (symbol: string, closes: number[], price: number) =>
  history(symbol, [...closes.map((x, i) => bar(DAYS_BEFORE[i]!, Number(x.toFixed(4)), 90_000)), bar("2026-12-21", Number(closes[0]!.toFixed(4)), 90_000), bar("2026-12-22", price, 90_000)]);

test("days that Yahoo has on the shares of a split to come go back, and no split is noted", async () => {
  // As JZ on the evening before its 1 for 15: the days before were fifteen times too high.
  const early = upTo("AHEAD", cents(1.11).map((x) => x * 15), 1.14);
  await look(early, 1.11);
  const { bars, splits } = repaired(early);
  assert.deepEqual([bars.length, bars.at(-2)!.close, bars.at(-1)!.close, splits], [14, 1.11, 1.14, []]);
  assert.equal(foundSplits("AHEAD")[0]!.isAhead, true);
  // The other way: 2 for 1 the next day.
  const down = upTo("DOWN", cents(150.11).map((x) => x / 2), 151);
  await look(down, 150.11);
  assert.deepEqual([repaired(down).bars.at(-2)!.close, repaired(down).splits], [150.11, []]);
});

test("a split that has been, and that Yahoo lists late, is noted as before", async () => {
  for (const [symbol, before, by] of [["LATEDOWN", 30.11, 1 / 15], ["LATEUP", 1.11, 15]] as const) {
    const raw = upTo(symbol, cents(before), before * by * 1.02);
    await look(raw, before * by);
    assert.deepEqual([repaired(raw).splits.length, foundSplits(symbol)[0]!.isAhead], [1, undefined], symbol);
  }
});

test("another computer hears that a split was still to come", () => {
  takeFound({ splits: [{ symbol: "TOLD", date: "2026-12-22", ratio: 15, jump: 0.068, isAhead: true }] });
  assert.equal(foundSplits("TOLD")[0]!.isAhead, true);
  assert.ok(allFound().splits.some((s) => s.symbol === "TOLD" && s.isAhead));
});
