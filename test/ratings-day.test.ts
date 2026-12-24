// The ratings are of the day the stored prices reach, whenever they're worked out: the public file is made in the
// evening and the website's night after midnight, and both have to say the same.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar, Period } from "../src/shared/types.ts";

process.env.SEC = "0";
const { db } = await import("../src/server/db.ts");
const { ownRanks, rank } = await import("../src/server/refresh.ts");
const { isSession } = await import("../src/shared/calendar.ts");

const LAST = "2026-01-20", later = Date.now() + 1e9, names = Array.from({ length: 10 }, (_, i) => `R${i}`);
const days: string[] = [];
for (let time = Date.parse(LAST); days.length < 300; time -= 86_400_000) {
  const day = new Date(time).toISOString().slice(0, 10);
  if (isSession(day)) days.unshift(day);
}
const bars = (pace: number) => days.map((time, i): Bar => ({ time, open: 20, high: 21 + pace * i, low: 19, close: 20 + pace * i, volume: 1e6 }));
const ENDS = [2022, 2023, 2024, 2025].flatMap((year) => ["03-31", "06-30", "09-30", "12-31"].map((day) => `${year}-${day}`)).slice(0, -1);
const quarters = (pace: number) => ENDS.map((end, i) => ({ end, eps: 1 + pace * i, sales: 1e8 * (1 + pace * i) })) as unknown as Period[];
const keep = (key: string, value: unknown) => db.prepare("INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)").run(key, JSON.stringify(value), later);

test("a rating worked out much later is of the prices' day, and not of the clock's", async () => {
  keep("symbols:3", names.map((symbol) => ({ symbol, name: `${symbol} Inc.`, exchange: "NYSE" })));
  keep("history:2:^GSPC", { symbol: "^GSPC", bars: bars(0.01), splits: [], firstTradeDate: null, fetchedAt: "" });
  for (const [i, symbol] of names.entries()) {
    db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, reading) VALUES (?, 'ok', ?, ?, '[]', 99)").run(symbol, JSON.stringify(bars(i / 100)), later);
    const annual = { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null };
    const company = { symbol, sic: "7372", industry: "Software", shares: 1e8, quarters: quarters(i / 50), years: [], annual };
    db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at) VALUES (?, 'ok', 'x', ?, ?)").run(symbol, JSON.stringify(company), later);
  }
  await rank();
  const own = ownRanks();
  assert.equal(own?.prices.date, LAST);
  // Their last quarter was new on that day, and is far too old today.
  assert.ok(names.every((symbol) => own.grades.ranks[symbol]!.earnings !== null), JSON.stringify(own.grades.unrated));
});
