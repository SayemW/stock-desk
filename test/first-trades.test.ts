import assert from "node:assert/strict";
import { test } from "node:test";
import { download, storedExtras } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { fillFirstTrades } from "../src/server/first-trades.ts";

const bar = { time: "2026-12-21", open: 1, high: 1, low: 1, close: 1, volume: 1 };
/** As a version before first trading days and dividends stored them. */
const store = (symbol: string) => db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits) VALUES (?, 'ok', ?, ?, '[]')").run(symbol, JSON.stringify([bar]), Date.now());
const first = (symbol: string) => storedExtras().get(symbol)?.firstTradeDate;

test("stored stocks without a first trading day get it, twenty at a time, and those without one aren't asked for again", async () => {
  const names = ["BRK.B", "NONE", ...Array.from({ length: 20 }, (_, i) => `ZZ${String.fromCharCode(65 + i)}`)];
  names.forEach(store);
  const asked: string[][] = [];
  const ask = async (url: string) => {
    const symbols = new URL(url).searchParams.get("symbols")!.split(",");
    asked.push(symbols);
    // The last two by themselves are unknown to it.
    if (symbols.length < 20) throw new HttpError(404, "none");
    const result = symbols.filter((s) => s !== "NONE").map((symbol) => ({ symbol, response: [{ meta: { firstTradeDate: 831_562_200, exchangeTimezoneName: "America/New_York" } }] }));
    return Response.json({ spark: { result } });
  };
  assert.equal(await fillFirstTrades(ask), 19);
  assert.deepEqual([asked.length, asked[0]!.length, asked[0]![0]], [2, 20, "BRK-B"]);
  assert.deepEqual([first("BRK.B"), first("NONE"), first("ZZT")], ["1996-05-08", null, null]);
  assert.equal(await fillFirstTrades(ask), 0);
  assert.equal(asked.length, 2);
});

test("a refusal stops it, and it goes on another time", async () => {
  store("LATER");
  await assert.rejects(fillFirstTrades(async () => { throw new HttpError(429, "too many"); }), /too many/);
  assert.equal(await fillFirstTrades(async () => Response.json({ spark: { result: [{ symbol: "LATER", response: [{ meta: { firstTradeDate: 0, exchangeTimezoneName: "UTC" } }] }] } })), 1);
  assert.equal(first("LATER"), "1970-01-01");
});

test("prices that an older version stored without dividends are fetched again at once", async () => {
  store("OLD");
  const fetched: string[] = [];
  const fetchHistory = async (symbol: string) => { fetched.push(symbol); return { symbol, bars: [bar], splits: [], dividends: [], firstTradeDate: null, fetchedAt: "" }; };
  await download(["OLD"], fetchHistory);
  await download(["OLD"], fetchHistory);
  assert.deepEqual(fetched, ["OLD"]);
});
