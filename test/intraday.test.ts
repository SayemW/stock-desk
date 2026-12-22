import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError } from "../src/server/fetch.ts";
import { makeIntraday, parseEntries, readEvery } from "../src/server/intraday.ts";
import { patient } from "../src/server/patient.ts";
import { barStart, joined, onGrid, type IntradayBar } from "../src/shared/intraday.ts";

const sec = (text: string) => Date.parse(text) / 1000;
const bar = (at: string, close: number, volume = 10): IntradayBar => ({ at: sec(at), open: close, high: close + 1, low: close - 1, close, volume });

test("bars start on a grid from the open, in summer and winter and on half days", () => {
  const start = (at: string, every: 5 | 60) => barStart(sec(at), every);
  assert.equal(start("2026-12-22T14:30:00Z", 60), sec("2026-12-22T14:30:00Z"));
  assert.equal(start("2026-12-22T18:11:25Z", 60), sec("2026-12-22T17:30:00Z"));
  assert.equal(start("2026-12-22T18:11:25Z", 5), sec("2026-12-22T18:10:00Z"));
  assert.equal(start("2026-07-22T13:34:59Z", 5), sec("2026-07-22T13:30:00Z"));
  assert.equal(start("2026-12-22T21:00:00Z", 60), sec("2026-12-22T20:30:00Z"), "the closing price ends the last bar");
  assert.equal(start("2026-12-24T18:00:00Z", 60), sec("2026-12-24T17:30:00Z"));
  for (const out of ["2026-12-22T14:29:00Z", "2026-12-22T21:01:00Z", "2026-12-24T18:05:00Z", "2026-12-25T16:00:00Z"]) assert.equal(start(out, 5), null, out);
});

test("the price of just now goes into the bar it belongs to", () => {
  const bars = onGrid([bar("2026-12-22T18:05:00Z", 100), bar("2026-12-22T18:10:00Z", 101), { ...bar("2026-12-22T18:11:03Z", 104, 0), high: 104, low: 104 }], 5);
  assert.deepEqual(bars.map((b) => b.close), [100, 104]);
  assert.deepEqual(bars[1], { at: sec("2026-12-22T18:10:00Z"), open: 101, high: 104, low: 100, close: 104, volume: 10 });
});

test("newer bars take the place of those from their start on", () => {
  const older = [bar("2026-12-21T20:55:00Z", 1), bar("2026-12-22T14:30:00Z", 2)];
  assert.deepEqual(joined(older, [bar("2026-12-22T14:30:00Z", 3), bar("2026-12-22T14:35:00Z", 4)]).map((b) => b.close), [1, 3, 4]);
  assert.deepEqual(joined(older, []), older);
});

const answer = (entries: IntradayBar[]) => {
  const all = (key: "open" | "high" | "low" | "close" | "volume") => entries.map((e) => e[key]);
  return { chart: { result: [{ meta: { chartPreviousClose: 99 }, timestamp: entries.map((e) => e.at),
    indicators: { quote: [{ open: all("open"), high: all("high"), low: all("low"), close: all("close"), volume: all("volume") }] } }] } };
};

test("an entry without prices is left out", () => {
  const two = answer([bar("2026-12-22T18:05:00Z", 100), bar("2026-12-22T18:10:00Z", 101)]);
  const quote: Partial<Record<string, (number | null)[]>> = two.chart.result[0]!.indicators.quote[0]!;
  quote.close = [100, null];
  assert.equal(parseEntries(two).length, 1);
  assert.deepEqual(parseEntries({ chart: {} }), []);
});

test("asks for everything once, then for today's, and for everything again the next day", async () => {
  const state = { now: Date.parse("2026-12-22T18:00:10Z"), urls: [] as string[], entries: [bar("2026-12-21T20:55:00Z", 90), bar("2026-12-22T17:55:00Z", 100)] };
  const intraday = makeIntraday(patient((url) => {
    state.urls.push(new URL(url).searchParams.get("range")!);
    return Promise.resolve(Response.json(answer(state.entries)));
  }, () => state.now), () => state.now);
  const first = await intraday("AAPL", 5);
  assert.equal(first.previousClose, 99);
  await intraday("AAPL", 5);
  assert.deepEqual(state.urls, ["60d"], "kept for the minute");
  state.now += 60_000;
  state.entries = [bar("2026-12-22T17:55:00Z", 101), bar("2026-12-22T18:00:00Z", 102)];
  assert.deepEqual((await intraday("AAPL", 5)).bars.map((b) => b.close), [90, 101, 102]);
  state.now = Date.parse("2026-12-23T15:00:00Z");
  await intraday("AAPL", 5);
  assert.deepEqual(state.urls, ["60d", "1d", "60d"]);
});

test("a refusal keeps what there is, and says so where there is nothing", async (t) => {
  t.mock.method(console, "error", () => {});
  let refuse = false;
  let now = Date.parse("2026-12-22T18:00:10Z");
  const intraday = makeIntraday(patient(() => (refuse ? Promise.reject(new HttpError(429, "refused")) : Promise.resolve(Response.json(answer([bar("2026-12-22T17:55:00Z", 100)])))), () => now), () => now);
  await intraday("AAPL", 5);
  refuse = true;
  now += 60_000;
  assert.equal((await intraday("AAPL", 5)).bars.length, 1);
  await assert.rejects(intraday("NVDA", 5), HttpError);
});

test("reads the minutes asked for", () => {
  assert.equal(readEvery(null), 5);
  assert.equal(readEvery("60"), 60);
  assert.throws(() => readEvery("7"), HttpError);
});

test("where Yahoo refuses the longest range, two years are asked for, and nothing is paused", async (t) => {
  t.mock.method(console, "error", () => {});
  const urls: string[] = [];
  const now = Date.parse("2026-12-22T18:00:10Z");
  const client = patient((url) => {
    const range = new URL(url).searchParams.get("range")!;
    urls.push(range);
    return range === "730d" ? Promise.reject(new HttpError(422, "not available")) : Promise.resolve(Response.json(answer([bar("2026-12-22T17:30:00Z", 100)])));
  }, () => now);
  const intraday = makeIntraday(client, () => now);
  assert.equal((await intraday("ZBAO", 60)).bars.length, 1);
  await intraday("ZBAO", 60);
  assert.deepEqual(urls, ["730d", "2y"]);
  assert.ok(client.ready());
});
