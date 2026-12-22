import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar, History, Split } from "../src/shared/types.ts";

const { download, keptPrices } = await import("../src/server/bulk.ts");
const { findSplit, foundOn, foundSplits } = await import("../src/server/found-splits.ts");
const { recentHistory, repaired } = await import("../src/server/yahoo.ts");

const EVENING = Date.parse("2026-12-22T22:17:00Z");
const bar = (time: string, price: number, volume: number): Bar => ({ time, open: price, high: price, low: price, close: price, volume });
const history = (symbol: string, bars: Bar[], splits: Split[] = []): History => ({ symbol, bars, splits, firstTradeDate: null, fetchedAt: "" });
const old = [bar("2026-12-17", 0.1, 90_000), bar("2026-12-18", 0.1, 90_000), bar("2026-12-21", 0.1, 90_000)];

/** Looks once, and says how often Yahoo was asked. */
async function look(raw: History, close: number | null, now = EVENING) {
  let asked = 0;
  await findSplit(raw, async () => (asked++, close), now);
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

test("without a whole ratio that fits the jump, nothing is remembered", async () => {
  const rise = history("UP", [...old, bar("2026-12-22", 0.8, 900)]);
  // A real rise, a ratio that isn't whole, one far from the jump, and no answer.
  for (const close of [0.1, 0.74, 2, null]) assert.equal(await look(rise, close), 1);
  assert.deepEqual(foundSplits("UP"), []);
  await look(rise, 0.8);
  // The opening price was put right later in the evening.
  await look(history("UP", [...old, { ...bar("2026-12-22", 0.8, 900), open: 0.9 }]), 0.8);
  assert.equal(Math.round(foundSplits("UP")[0]!.jump * 10) / 10, 9);
  assert.deepEqual([foundSplits("UP").length, foundOn("2026-12-22")], [1, ["UP", "ZB"]]);
});

test("nobody is asked where the answer would be of no use", async () => {
  const last = bar("2026-12-22", 2.8, 3000), raw = history("NO", [...old, last]);
  const asked = [
    // A day still trading, a missing day, and the next morning.
    await look(history("NO", [...old, { ...last, partial: true }]), 3),
    await look(history("NO", [...old.slice(0, -1), last]), 3),
    await look(raw, 3, Date.parse("2026-12-23T13:00:00Z")),
  ];
  assert.deepEqual([asked, foundSplits("NO")], [[0, 0, 0], []]);
});

test("a download asks for the close before only when it would leave the older days out", async (t) => {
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
