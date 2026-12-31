import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError } from "../src/server/fetch.ts";
import { FRESH, makeLive, parseSpark, readRequest } from "../src/server/live.ts";
import { patient } from "../src/server/patient.ts";
import { outsidesUrl } from "../src/shared/outside-hours.ts";
import { sparkUrl } from "../src/shared/spark.ts";
import { atPrice, newestAt, phaseAt, settledAt, splitSince, withPrice, withToday, type LiveAnswer, type Phase } from "../src/shared/live.ts";
import { sessionBefore } from "../src/shared/calendar.ts";
import { easternTime } from "../src/shared/eastern.ts";
import { NOT_KNOWN } from "../src/shared/volume.ts";
import type { Bar, History } from "../src/shared/types.ts";

const at = (text: string) => Date.parse(text);
const TRADING = at("2026-12-22T17:40:00Z"); // a Tuesday, 12:40 in New York

const spark = (symbol: string, price: number, when: number) => ({ symbol, response: [{
  meta: { chartPreviousClose: 100, regularMarketVolume: 7000, regularMarketDayHigh: 112, regularMarketDayLow: 99 },
  timestamp: [when / 1000], indicators: { quote: [{ close: [price] }] },
}] });
const chart = (when: number, volume = 5000) => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "America/New_York", chartPreviousClose: 100, regularMarketTime: when / 1000, currentTradingPeriod: { regular: { end: at("2026-12-22T21:00:00Z") / 1000 } } },
  timestamp: [when / 1000],
  indicators: { quote: [{ open: [101], high: [104], low: [99], close: [103], volume: [volume] }] },
}] } });

const bar = (time: string, close: number): Bar => ({ time, open: 1, high: 9, low: 1, close, volume: 1 });
const prices = (...days: [string, number][]): History =>
  ({ symbol: "A", bars: days.map(([time, close]) => bar(time, close)), splits: [], firstTradeDate: null, fetchedAt: "2026-12-29T15:00:00Z" });
const closes = (h: History | null) => h?.bars.map((b) => b.close);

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

test("the phases of a day, a half day and a holiday", () => {
  assert.equal(phaseAt(at("2026-12-22T14:29:00Z")), "closed");
  assert.equal(phaseAt(at("2026-12-22T14:30:00Z")), "open");
  assert.equal(phaseAt(at("2026-12-22T21:24:00Z")), "open", "the closing auction is still printing");
  assert.equal(phaseAt(at("2026-12-22T21:25:00Z")), "after");
  assert.equal(phaseAt(at("2026-12-24T18:25:00Z")), "after");
  assert.equal(phaseAt(at("2026-12-25T17:00:00Z")), "closed");
  assert.equal(settledAt(at("2026-12-22T23:30:20Z")), at("2026-12-22T21:25:00Z"));
});

test("reads a price and its change, and leaves out what has none", () => {
  const empty = { symbol: "EMPTY", response: [{ meta: {}, timestamp: [1], indicators: { quote: [{ close: [null] }] } }] };
  const answer = { spark: { result: [spark("BRK-B", 110, TRADING), empty] } };
  const quote = { price: 110, change: 10, at: TRADING };
  assert.deepEqual([...parseSpark(["BRK.B", "GONE", "EMPTY"], answer, false)], [["BRK.B", { ...quote, soFar: { high: 112, low: 99, volume: 7000 } }]]);
  assert.deepEqual([...parseSpark(["BRK.B"], answer, true)], [["BRK.B", { ...quote, whole: { close: 110, high: 112, low: 99, volume: 7000 } }]]);
  assert.equal(parseSpark(["^GSPC"], { spark: { result: [spark("^GSPC", 110, TRADING)] } }, true).get("^GSPC")!.whole!.volume, NOT_KNOWN, "an index's may be only a part");
  assert.equal(parseSpark(["A"], { spark: { result: null } }, true).size, 0);
});

test("a stock whose answer's head is of an earlier day than its price is left out, as a row and as the open stock", async () => {
  // CSTE on 24 December 2026, whose head was still that of the 22nd.
  const now = at("2026-12-24T19:00:00Z"), opened = at("2026-12-24T14:30:00Z");
  const look = async (last: string) => {
    const head = { chartPreviousClose: 0.069, regularMarketVolume: 14_245_061, regularMarketDayHigh: 0.075, regularMarketDayLow: 0.05, regularMarketTime: at(last) / 1000 };
    const row = (symbol: string) => ({ symbol, response: [{ ...spark(symbol, 0.018, opened).response[0]!, meta: head }] }), own = chart(opened).chart.result[0]!;
    const answers = { spark: { result: [row("CSTE"), row("OTHER")] } }, bar = { chart: { result: [{ ...own, meta: { ...own.meta, ...head, currentTradingPeriod: { regular: { end: at("2026-12-24T18:00:00Z") / 1000 } } } }] } };
    const client = patient((url) => Promise.resolve(Response.json(url.includes("/chart/") ? bar : answers)), () => now);
    const { quotes, today } = await makeLive(client, () => now)({ symbols: ["CSTE", "OTHER"], open: "CSTE" });
    return [Object.keys(quotes), today?.bar.volume];
  };
  assert.deepEqual(await look("2026-12-22T21:00:01Z"), [[], undefined]);
  assert.deepEqual(await look("2026-12-24T18:00:01Z"), [["CSTE", "OTHER"], 5000]);
});

test("in the evening an index's volume that is only a part comes as not known, by its bar and by its row", async () => {
  const days: string[] = [], evening = at("2026-12-23T22:10:00Z");
  for (let day = "2026-12-23"; days.length < 22; day = sessionBefore(day)) days.unshift(day);
  const month = (last: number, lost = false) => {
    const kept = days.filter((day) => !lost || day !== "2026-12-22"), list = (value: number) => kept.map(() => value);
    return { chart: { result: [{ meta: { exchangeTimezoneName: "America/New_York", chartPreviousClose: 50, regularMarketTime: at("2026-12-23T21:31:24Z") / 1000, currentTradingPeriod: { regular: { end: at("2026-12-23T21:00:00Z") / 1000 } } },
      timestamp: kept.map((day) => at(`${day}T14:30:00Z`) / 1000), indicators: { quote: [{ open: list(100), high: list(112), low: list(99), close: list(100).with(-1, 103), volume: list(5500).with(-1, last) }] } }] } };
  };
  const look = async (last: number, lost = false) => {
    const urls: string[] = [], client = patient(async (url) => {
      urls.push(url);
      return Response.json(url.includes("/chart/") ? month(last, lost) : { spark: { result: [spark("^GSPC", 103, evening)] } });
    }, () => evening);
    const { today, quotes } = await makeLive(client, () => evening)({ symbols: ["^GSPC"], open: "^GSPC" });
    assert.ok(urls.some((url) => url.includes("range=1mo")));
    return [today!.bar.time, today!.bar.volume, today!.previousClose, quotes["^GSPC"]!.whole!.volume, quotes["^GSPC"]!.change];
  };
  assert.deepEqual(await look(2130), ["2026-12-23", 0, 100, 0, 3]);
  assert.deepEqual(await look(3600), ["2026-12-23", 3600, 100, 3600, 3], "a quiet day");
  assert.deepEqual(await look(2130, true), ["2026-12-23", 0, null, 0, 3], "after a lost day the close before isn't there to compare with");
});

test("checks what is asked for", () => {
  assert.deepEqual(readRequest({ symbols: ["AAPL", "NVDA"], open: "NVDA" }), { symbols: ["NVDA", "AAPL"], open: "NVDA" });
  for (const bad of [null, {}, { symbols: "AAPL" }, { symbols: ["a&b=c"] }, { symbols: [], open: 5 }, { symbols: Array.from({ length: 81 }, (_, i) => `S${i}`) }]) {
    assert.throws(() => readRequest(bad), HttpError);
  }
});

test("the open stock's price has the time of its bar, which is asked for more often than the rows", async () => {
  const { state, live } = fake(), ask = async () => (await live({ symbols: ["S0", "S1"], open: "S0" })).quotes;
  await ask();
  state.now += 6000;
  const { S0, S1 } = await ask();
  assert.deepEqual([S0!.at, S1!.at], [TRADING + 6000, TRADING].map((when) => Math.floor(when / 1000) * 1000));
});

test("asks in batches of 20, for the open stock again after five seconds and for the others after twenty", async () => {
  const { state, live } = fake();
  const symbols = Array.from({ length: 45 }, (_, i) => `S${i}`);
  const answer = await live({ symbols, open: "S0" });
  assert.equal(state.urls.length, 4, "three batches and the open stock");
  assert.equal(Object.keys(answer.quotes).length, 45);
  assert.deepEqual(answer.today, { symbol: "S0", bar: { time: "2026-12-22", open: 101, high: 104, low: 99, close: 103, volume: 5000, partial: true }, previousClose: 100, at: TRADING });
  state.now += 4000;
  await live({ symbols, open: "S0" });
  assert.equal(state.urls.length, 4);
  state.now += 1000;
  await live({ symbols, open: "S0" });
  assert.equal(state.urls.length, 5, "the open stock's");
  state.now += 15_000;
  await live({ symbols, open: "S0" });
  assert.equal(state.urls.length, 9);
});

test("an arrow key held down asks for no more than thirty at once and one a second", async () => {
  const { state, live } = fake();
  for (let i = 0; i < 200; i++) {
    await live({ symbols: [], open: `S${i}` });
    state.now += 300;
  }
  assert.ok(state.urls.length > 80 && state.urls.length <= 91, `${state.urls.length} in a minute`);
});

test("a step to the next stock takes one request, and its row has the same price", async () => {
  const { state, live } = fake();
  const { quotes } = await live({ symbols: ["NVDA"], open: "NVDA" });
  assert.equal(state.urls.length, 1);
  assert.deepEqual(quotes.NVDA, { price: 103, change: 3, at: TRADING, soFar: { high: 104, low: 99, volume: 5000 } });
  // Left again, it's a row like the others, with a price that is still fresh.
  assert.equal((await live({ symbols: ["NVDA"], open: null })).quotes.NVDA?.price, 103);
  assert.equal(state.urls.length, 1);
});

test("when little is left the open stock comes before the rows", async () => {
  const { state, live } = fake();
  for (let i = 0; i < 25; i++) await live({ symbols: [`R${i}`], open: null });
  assert.equal(state.urls.length, 20, "the last ten aren't for rows");
  for (let i = 0; i < 12; i++) await live({ symbols: [], open: `S${i}` });
  assert.equal(state.urls.length, 30);
  state.now += 1000;
  await live({ symbols: ["R30"], open: "S20" });
  assert.equal(state.urls.length, 31);
  assert.ok(state.urls.at(-1)!.includes("/chart/S20"));
});

test("a stock without a bar is asked for no more often than others", async () => {
  const { state, live } = fake();
  state.fail = new HttpError(404, "No data");
  for (let i = 0; i < 10; i++) {
    await live({ symbols: [], open: "GONE" });
    state.now += 1000;
  }
  assert.equal(state.urls.length, 2);
});

test("a row is in one request at a time, whatever else is in view", async () => {
  const { state, live } = fake();
  const both = [live({ symbols: ["A", "B"], open: null }), live({ symbols: ["B", "C"], open: null })];
  assert.deepEqual(Object.keys((await Promise.all(both))[1]!.quotes), ["B", "C"]);
  assert.deepEqual(state.urls.map((url) => new URL(url).searchParams.get("symbols")), ["A,B", "C"]);
});

test("two tabs asking at once share the requests", async () => {
  const { state, live } = fake();
  await Promise.all([live({ symbols: ["AAPL"], open: null }), live({ symbols: ["AAPL"], open: null })]);
  assert.equal(state.urls.length, 1);
});

test("asks for no price of the day while the market is closed, and once after the close", async () => {
  const { state, live } = fake(at("2026-12-22T13:00:00Z")), ofDay = () => state.urls.filter((url) => url.includes("interval=1d"));
  assert.deepEqual(await live({ symbols: ["AAPL"], open: null }), { phase: "closed", quotes: {}, today: null });
  assert.equal(ofDay().length, 0);
  state.now = at("2026-12-22T21:24:50Z");
  state.traded = at("2026-12-22T21:00:00Z");
  await live({ symbols: ["AAPL"], open: null });
  state.now = at("2026-12-22T21:25:20Z");
  await live({ symbols: ["AAPL"], open: null });
  assert.equal(ofDay().length, 2);
  state.now = at("2026-12-23T02:00:00Z");
  assert.equal((await live({ symbols: ["AAPL"], open: null })).quotes.AAPL?.price, 105);
  assert.equal(ofDay().length, 2);
});

test("once the day is over a row has its volume, and the open stock that of its own bar", async () => {
  const { state, live } = fake(at("2026-12-22T21:25:20Z"));
  state.traded = at("2026-12-22T21:00:00Z");
  const { quotes, today } = await live({ symbols: ["AAPL", "AXP"], open: "AAPL" });
  assert.deepEqual(quotes.AXP!.whole, { close: 105, high: 112, low: 99, volume: 7000 });
  assert.equal(today!.bar.partial, undefined);
  assert.deepEqual(quotes.AAPL!.whole, { close: 103, high: 104, low: 99, volume: 5000 });
  assert.equal(quotes.AAPL!.price, 103);
});

test("the open stock's volume shows from the close on, and is asked for again every half hour of the evening, as it still grows", async () => {
  const { state, live } = fake(), found: number[][] = [];
  state.traded = at("2026-12-22T21:00:00Z");
  for (const [time, volume] of [["21:02:00", 5000], ["21:25:20", 5100], ["21:55:10", 5200], ["21:55:20", 5300], ["22:25:20", 6900]] as const) {
    Object.assign(state, { now: at(`2026-12-22T${time}Z`), volume });
    const { today } = await live({ symbols: ["AAPL"], open: "AAPL" });
    found.push([today!.bar.volume, state.urls.filter((url) => url.includes("/chart/AAPL?range=1d&interval=1d")).length]);
  }
  assert.deepEqual(found, [[5000, 1], [5100, 2], [5100, 2], [5300, 3], [6900, 4]]);
});

test("a stock that hasn't traded today has no live price", async () => {
  const { state, live } = fake();
  state.traded = at("2026-12-21T20:59:00Z");
  assert.deepEqual(await live({ symbols: ["THIN"], open: "THIN" }), { phase: "open", quotes: {}, today: null });
});

test("after a refusal nothing is asked for five seconds, then ten, up to a minute, and one request alone tries", async (t) => {
  t.mock.method(console, "error", () => {});
  const { state, live } = fake();
  const wanted = { symbols: Array.from({ length: 60 }, (_, i) => `S${i}`), open: null };
  await live(wanted);
  state.fail = new HttpError(429, "refused");
  state.now += 60_000;
  const asksAt = async (ms: number) => {
    state.urls = [];
    state.now += ms;
    assert.equal((await live(wanted)).quotes.S0?.price, 105, "the last prices stay");
    return state.urls.length;
  };
  assert.equal(await asksAt(0), 3);
  for (const wait of [5000, 10_000, 20_000, 40_000, 60_000, 60_000]) assert.deepEqual([await asksAt(wait - 1), await asksAt(1)], [0, 1], `${wait}`);
  state.fail = null;
  assert.deepEqual([await asksAt(60_000), await asksAt(0)], [1, 2], "once that is answered, the others");
});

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

test("an answer that fails on the way stops requests for five seconds, then ten", async (t) => {
  t.mock.method(console, "error", () => {});
  const { state, live } = fake(), wanted = { symbols: ["AAPL"], open: null };
  const asksAfter = async (ms: number) => {
    const before = state.urls.length;
    state.now += ms;
    await live(wanted);
    return state.urls.length > before;
  };
  for (const fail of [new HttpError(502, "Yahoo answered 502"), new TypeError("fetch failed")]) {
    state.fail = fail;
    assert.deepEqual([await asksAfter(60_000), await asksAfter(4900), await asksAfter(100), await asksAfter(9900)], [true, false, true, false]);
    state.fail = null;
    assert.ok(await asksAfter(100));
  }
});

test("a stock Yahoo doesn't know doesn't stop the others", async (t) => {
  t.mock.method(console, "error", () => {});
  const { state, live } = fake();
  state.fail = new HttpError(404, "unknown");
  await live({ symbols: ["GONE"], open: null });
  state.fail = null;
  assert.equal((await live({ symbols: ["AAPL"], open: null })).quotes.AAPL?.price, 105);
});

test("today's bar replaces today's, follows yesterday's, and never goes before a later one", () => {
  const history = prices(["2026-12-21", 5], ["2026-12-22", 6]);
  assert.deepEqual(closes(withToday(history, { bar: bar("2026-12-22", 7), previousClose: null })), [5, 7]);
  assert.deepEqual(closes(withToday(history, { bar: bar("2026-12-23", 8), previousClose: null })), [5, 6, 8]);
  assert.equal(withToday(history, { bar: bar("2026-12-18", 1), previousClose: null }), history);
  assert.deepEqual(closes(history), [5, 6], "the kept history isn't changed");
  assert.deepEqual(closes(withToday(prices(["2026-12-24", 5]), { bar: bar("2026-12-28", 6), previousClose: null })), [5, 6], "over Christmas and a weekend");
});

test("a page left open overnight has to load the days between again", () => {
  assert.equal(withToday(prices(["2026-12-18", 95], ["2026-12-21", 100]), { bar: bar("2026-12-23", 110), previousClose: null }), null, "a day is missing");
  const unfinished = prices(["2026-12-18", 95], ["2026-12-21", 100]);
  unfinished.bars[1]!.partial = true;
  assert.equal(withToday(unfinished, { bar: bar("2026-12-22", 110), previousClose: null }), null, "yesterday was still trading");
  assert.deepEqual(closes(withToday(unfinished, { bar: bar("2026-12-21", 104), previousClose: null })), [95, 104]);
});

test("the index takes a price on today's bar, or as a new one", () => {
  const history = prices(["2026-12-21", 5], ["2026-12-22", 6]);
  history.bars[1]!.open = 2;
  const moved = withPrice(history, { price: 12, change: null, at: TRADING });
  assert.deepEqual(moved?.bars.at(-1), { time: "2026-12-22", open: 2, high: 12, low: 1, close: 12, volume: 1, partial: true });
  assert.deepEqual(closes(withPrice(prices(["2026-12-21", 5]), { price: 7, change: null, at: TRADING })), [5, 7]);
  assert.equal(withPrice(prices(["2026-12-18", 5]), { price: 7, change: null, at: TRADING }), null, "a day is missing");
});

test("a history from before today may miss today's split, so it isn't joined", () => {
  const history = { ...prices(["2026-12-21", 1000]), fetchedAt: "2026-12-22T04:59:00Z" }; // 23:59 the day before in New York
  assert.equal(withToday(history, { bar: bar("2026-12-22", 100), previousClose: null }), null, "a 10:1 split would read as -90%");
  assert.deepEqual(closes(withToday({ ...history, fetchedAt: "2026-12-22T05:01:00Z" }, { bar: bar("2026-12-22", 990), previousClose: null })), [1000, 990]);
});

test("prices of the evening before take today's bar where the close before it tells of a split, and an index always", () => {
  const history = { ...prices(["2026-12-21", 1000]), fetchedAt: "2026-12-21T22:30:00Z" };
  assert.deepEqual(closes(withToday(history, { bar: bar("2026-12-22", 990), previousClose: 1000 })), [1000, 990]);
  assert.deepEqual(closes(withToday(history, { bar: bar("2026-12-22", 101), previousClose: 100 })), [100, 101], "a 10:1 split overnight");
  assert.deepEqual(closes(withPrice({ ...history, symbol: "^GSPC" }, { price: 1010, change: null, at: TRADING })), [1000, 1010]);
});

test("tells a split from any other difference between two closes", () => {
  assert.equal(splitSince(0.106, 3.18), 30);
  assert.equal(splitSince(1000, 100.02), 1 / 10);
  assert.equal(splitSince(90, 60), 1 / 1.5);
  assert.equal(splitSince(2.44, 9.119173).toFixed(4), "3.7374", "SMX, 1 for 3.737367");
  assert.equal(splitSince(9.119173, 2.44), 1, "a close before that much lower isn't one");
  for (const [stored, before] of [[100, 100], [100, 100.4], [100, 88], [100, 170]] as const) assert.equal(splitSince(stored, before), 1);
});

test("on a split's first day the older bars are put on today's shares, once", () => {
  // ZBAO, 1-for-30 on 2026-12-22: Yahoo's own older bars weren't adjusted that day.
  const history = { ...prices(["2026-12-18", 0.127], ["2026-12-21", 0.106], ["2026-12-22", 3.02]), fetchedAt: "2026-12-22T15:00:00Z" };
  const today = { bar: bar("2026-12-22", 3.1), previousClose: 3.18 };
  const joined = withToday(history, today)!;
  assert.deepEqual(closes(joined)!.map((x) => +x.toFixed(4)), [3.81, 3.18, 3.1]);
  assert.equal(joined.bars[0]!.volume, 1 / 30);
  assert.deepEqual(closes(withToday(joined, today)), closes(joined), "the next minute changes nothing more");
  assert.deepEqual(closes(withToday(prices(["2026-12-18", 0.106], ["2026-12-22", 3]), today)), [0.106, 3.1], "with a day missing nothing is compared");
});

test("the time shown is the newest price's, and a quiet stock's answer doesn't set it back", () => {
  const answer = (phase: Phase, ...times: number[]): LiveAnswer => ({ phase, quotes: Object.fromEntries(times.map((when, i) => [`S${i}`, { price: 1, change: null, at: when }])), today: null });
  const newest = newestAt(answer("open", TRADING - 60_000, TRADING), 0);
  assert.equal(easternTime(newest), "12:40 PM ET");
  assert.deepEqual([newestAt(answer("open", TRADING - 3_600_000), newest), newestAt(answer("open"), newest), newestAt(answer("closed"), newest)], [TRADING, TRADING, 0]);
});

test("what follows from the price moves with it, and the rest stays", () => {
  const stored = { price: 100, change: 1, marketValue: 5000, priceEarnings: 20, dividendYield: 2, offHigh: -20, aboveLow: 25, volumeVsAverage: 40, epsChange0: null };
  const now = atPrice({ values: stored, priceDay: "2026-12-21" }, { price: 110, change: 10, day: "2026-12-22" });
  const near = (id: keyof typeof stored, to: number) => assert.ok(Math.abs(Number(now[id]) - to) < 1e-9, `${id} ${String(now[id])}`);
  near("price", 110); near("change", 10); near("marketValue", 5500); near("priceEarnings", 22); near("dividendYield", 2 / 1.1); near("offHigh", -12); near("aboveLow", 37.5);
  assert.ok(!("volumeVsAverage" in now) && !("epsChange0" in now));
});

test("a new high or low counts as the year's, and a split doesn't move the market value", () => {
  const stored = { price: 100, marketValue: 5000, offHigh: -5, aboveLow: 5 };
  assert.equal(atPrice({ values: stored, priceDay: "2026-12-21" }, { price: 120, change: 20, day: "2026-12-22" }).offHigh, 0);
  assert.equal(atPrice({ values: stored, priceDay: "2026-12-21" }, { price: 80, change: -20, day: "2026-12-22" }).aboveLow, 0);
  const split = atPrice({ values: stored, priceDay: "2026-12-21" }, { price: 25, change: 0, day: "2026-12-22" });
  assert.deepEqual([split.marketValue, split.offHigh], [5000, -5]);
  assert.deepEqual(atPrice({ values: { price: null, marketValue: 5 }, priceDay: "2026-12-21" }, { price: 25, change: null, day: "2026-12-22" }), { price: 25, change: null });
});

test("each round of the rows asks Yahoo under a new address, as its own store keeps an answer for minutes", () => {
  const at = (ms: number) => sparkUrl(["AAPL", "BRK-B"], TRADING + ms), outside = (ms: number) => outsidesUrl(["AAPL"], TRADING + ms);
  assert.notEqual(at(0), at(FRESH.rows));
  assert.notEqual(outside(0), outside(55_000));
  // Those who ask close together share one answer in the host's store.
  const start = Math.ceil(TRADING / 15_000) * 15_000 - TRADING;
  assert.equal(at(start), at(start + 14_999));
  assert.notEqual(at(start), at(start + 15_000));
});

test("a split of today leaves a volume before it that isn't known as it is", () => {
  const before: Bar[] = [{ ...bar("2026-12-18", 100), volume: 300 }, { ...bar("2026-12-21", 100), volume: NOT_KNOWN }];
  const joined = withToday({ ...prices(), bars: before }, { bar: bar("2026-12-22", 10), previousClose: 10 })!;
  assert.deepEqual(joined.bars.map((b) => [b.close, Math.round(b.volume)]), [[10, 3000], [10, NOT_KNOWN], [10, 1]]);
});
