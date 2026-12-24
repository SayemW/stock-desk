// A stock that didn't trade on the latest days shows its last price as soon as that is known, also while others are on their way.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.SEC = "0";
const { cached, db } = await import("../src/server/db.ts");
const { dueSession } = await import("../src/server/catch-up.ts");
const { rank, ranks } = await import("../src/server/refresh.ts");
const { stocksOf } = await import("../src/server/measures.ts");
const { PRICE_READING } = await import("../src/server/yahoo.ts");
const { noteUntraded } = await import("../src/server/untraded.ts");
const { closedAt, sessionBefore } = await import("../src/shared/calendar.ts");

test("a stock that didn't trade isn't taken for one whose days are still to come, and one whose days came empty is", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  // In the evening: once the next session has begun, a day that isn't there isn't to be had.
  const now = closedAt("2026-12-23") + 3 * 3_600_000;
  t.mock.method(Date, "now", () => now);
  const due = dueSession(now), days = [due];
  while (days.length < 60) days.unshift(sessionBefore(days[0]!));
  const bars = days.map((time, i) => ({ time, open: 10, high: 12, low: 9, close: 10 + i / 100, volume: 1000 }));
  await cached("symbols:3", 3_600_000, async () => ["AAA", "EMPTY", "LATE", "OLD", "REST"].map((symbol) => ({ symbol, name: symbol, exchange: "NYSE" })));
  await cached("history:2:^GSPC", 3_600_000, async () => ({ symbol: "^GSPC", bars, splits: [], firstTradeDate: null, fetchedAt: "" }));
  const store = (symbol: string, upTo: number, at: number) => db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, dividends, reading) VALUES (?, 'ok', ?, ?, '[]', '[]', ?)")
    .run(symbol, JSON.stringify(bars.slice(0, upTo)), at, PRICE_READING);
  store("REST", 57, Date.now());
  noteUntraded("REST", due, now);
  store("EMPTY", 57, now);
  store("OLD", 57, 1);
  // Its days end early too, but of the newest one the close is known.
  store("LATE", 57, Date.now());
  for (const symbol of ["AAA", "LATE"]) db.prepare("INSERT INTO closes VALUES (?, ?, ?)").run(symbol, JSON.stringify({ days, close: bars.map((b) => b.close), firstTrade: null, partial: false }), Date.now());
  await rank();
  const stocks = stocksOf(ranks()), price = (symbol: string) => stocks.value(stocks.symbols.indexOf(symbol), "price") ?? null;
  assert.deepEqual([price("AAA"), price("REST"), price("EMPTY"), price("OLD"), price("LATE")], [bars[59]!.close, bars[56]!.close, null, null, bars[59]!.close]);
});
