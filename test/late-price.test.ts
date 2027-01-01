// The open stock's price where Yahoo refuses or fails: what is asked for first, and what the answer says of it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError } from "../src/shared/http-error.ts";
import { makeLive } from "../src/shared/live-prices.ts";
import { patient } from "../src/shared/patient.ts";

const at = (time: string) => Date.parse(time);
const TRADING = at("2026-12-22T17:40:00Z");
const spark = (symbol: string, price: number, when: number) => ({ symbol, response: [{
  meta: { chartPreviousClose: 100, regularMarketVolume: 7000, regularMarketDayHigh: 112, regularMarketDayLow: 99 },
  timestamp: [when / 1000], indicators: { quote: [{ close: [price] }] },
}] });
const chart = (when: number, volume = 5000) => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "America/New_York", chartPreviousClose: 100, regularMarketTime: when / 1000, currentTradingPeriod: { regular: { end: at("2026-12-22T21:00:00Z") / 1000 } } },
  timestamp: [when / 1000],
  indicators: { quote: [{ open: [101], high: [104], low: [99], close: [103], volume: [volume] }] },
}] } });

/** A stand-in for Yahoo, with a clock that the test moves. */
function fake(start = TRADING) {
  const state = { now: start, urls: [] as string[], fail: null as Error | null, traded: null as number | null, volume: 5000 };
  const client = patient(async (url) => {
    state.urls.push(url);
    if (state.fail) throw state.fail;
    const when = state.traded ?? state.now;
    if (url.includes("/chart/")) return Response.json(chart(when, state.volume));
    const names = new URL(url).searchParams.get("symbols")!.split(",");
    return Response.json({ spark: { result: names.map((n) => spark(n, 105, when)) } });
  }, () => state.now);
  const live = makeLive(client, () => state.now);
  return { state, live };
}

test("of a stock opened while Yahoo refuses, the answer says that its price isn't known, and of one that hasn't traded it doesn't", async (t) => {
  t.mock.method(console, "error", () => {});
  const { state, live } = fake();
  await live({ symbols: [], open: "KO" });
  state.fail = new HttpError(429, "refused");
  state.now += 5000;
  assert.equal((await live({ symbols: [], open: "KO" })).late, undefined, "it has one");
  assert.deepEqual(await live({ symbols: [], open: "WHLR" }), { phase: "open", quotes: {}, today: null, late: "429" });
  state.fail = null;
  state.now += 5000;
  const { late, today } = await live({ symbols: [], open: "WHLR" });
  assert.deepEqual([late, today?.bar.close], [undefined, 103]);
  state.traded = at("2026-12-21T20:59:00Z");
  assert.equal((await live({ symbols: [], open: "THIN" })).late, undefined);
  state.fail = new TypeError("fetch failed");
  assert.equal((await live({ symbols: [], open: "PEP" })).late, "no answer");
  state.now = at("2026-12-22T23:00:00Z");
  assert.equal((await live({ symbols: [], open: "PEP" })).late, undefined, "in the evening the close is right");
});

test("a stock that hasn't traded isn't called late, however long the rows take", async () => {
  const { state, live } = fake();
  state.traded = at("2026-12-21T20:59:00Z");
  await live({ symbols: [], open: "THIN" });
  state.now += 4000;
  // The clock goes on while the rows are asked for.
  Object.defineProperty(state, "fail", { get: () => { state.now += 1000; return null; } });
  assert.equal((await live({ symbols: ["KO"], open: "THIN" })).late, undefined);
});

test("after the close, a price after hours that can't be had doesn't keep the day's bar from being asked for", async (t) => {
  t.mock.method(console, "error", () => {});
  let now = at("2026-12-22T21:01:00Z"), bars = 0;
  const live = makeLive(patient(async (url) => {
    if (url.includes("includePrePost=true")) throw new HttpError(429, "refused");
    bars++;
    return Response.json(chart(now));
  }, () => now), () => now);
  for (let i = 0; i < 24; i++, now += 5000) await live({ symbols: [], open: "AAPL" });
  assert.equal(bars, 24);
});
