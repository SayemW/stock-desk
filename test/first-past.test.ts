import assert from "node:assert/strict";
import { test } from "node:test";
import { cached, db } from "../src/server/db.ts";
import { pastDay } from "../src/server/past.ts";
import type { Bar, SymbolInfo } from "../src/shared/types.ts";

const bars = Array.from({ length: 505 }, (_, i): Bar => ({
  time: new Date(Date.now() - (504 - i) * 86_400_000).toISOString().slice(0, 10), open: 10, high: 11, low: 9, close: 10, volume: 1000,
}));
const store = (symbol: string) => db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, dividends) VALUES (?, 'ok', ?, ?, '[]', '[]')").run(symbol, JSON.stringify(bars), Date.now());

test("a past day is shown only once the first download is through, as its ranks go by all stocks", async () => {
  await cached("symbols:3", 0, async () => ["A", "B"].map((symbol): SymbolInfo => ({ symbol, name: symbol, exchange: "" })));
  await cached("history:2:^GSPC", 0, async () => ({ symbol: "^GSPC", bars, splits: [], firstTradeDate: null, fetchedAt: "" }));
  const day = bars[400]!.time;
  store("A");
  await assert.rejects(pastDay(day), { status: 503, message: "Past days can be shown once the first download of prices is through" });
  store("B");
  assert.equal((await pastDay(day)).day, day);
});
