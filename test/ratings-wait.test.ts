// A new app shows the published ratings until Yahoo's share counts are there, and no groups' ranks: both go by them.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar } from "../src/shared/types.ts";

process.env.SEC = "0";
const { db } = await import("../src/server/db.ts");
const { rank, ranks, status, waitForCounts } = await import("../src/server/refresh.ts");
const { pastDay } = await import("../src/server/past.ts");
const { groupsDay } = await import("../src/server/groups.ts");
const { isSession, lastClosedSession } = await import("../src/shared/calendar.ts");

const last = lastClosedSession(Date.now()), names = Array.from({ length: 40 }, (_, i) => `R${i}`), later = Date.now() + 1e9;
const days: string[] = [];
for (let time = Date.parse(last); days.length < 300; time -= 86_400_000) {
  const day = new Date(time).toISOString().slice(0, 10);
  if (isSession(day)) days.unshift(day);
}
const bars = (pace: number) => days.map((time, i): Bar => ({ time, open: 20, high: 21 + pace * i, low: 19, close: 20 + pace * i, volume: 1e6 }));
const keep = (key: string, value: unknown) => db.prepare("INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)").run(key, JSON.stringify(value), later);

test("our own ratings take the published ones' place only once the share counts have been asked for", async () => {
  keep("symbols:3", names.map((symbol) => ({ symbol, name: `${symbol} Inc.`, exchange: "NYSE" })));
  keep("history:2:^GSPC", { symbol: "^GSPC", bars: bars(0.01), splits: [], firstTradeDate: null, fetchedAt: "" });
  for (const [i, symbol] of names.entries()) {
    db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, reading) VALUES (?, 'ok', ?, ?, '[]', 99)").run(symbol, JSON.stringify(bars(i / 100)), later);
    const annual = { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null };
    const company = { symbol, sic: "7372", industry: "Software", shares: i < 20 ? 1e8 : null, quarters: [], years: [], annual };
    db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at) VALUES (?, 'ok', 'x', ?, ?)").run(symbol, JSON.stringify(company), later);
  }
  const published = { prices: { date: last, ranked: 4000, prior: [], ratings: {} }, grades: { ranks: {}, unrated: {}, strength: { date: last, combined: {} } } };
  db.prepare("INSERT INTO published (id, day, built, kinds, ratings) VALUES (1, ?, 'b', ?, ?)").run(last, JSON.stringify(["companies", "ratings"]), JSON.stringify(published));
  waitForCounts();
  // Without published ones that can be used there are none, and never the unfinished ones.
  const day = (value: string) => db.prepare("UPDATE published SET day = ?").run(value);
  day("2020-01-02");
  await rank();
  assert.deepEqual([(await status()).ratingsFrom, ranks().prices, ranks().grades?.strength ?? null, groupsDay()], [null, null, null, null]);
  await assert.rejects(pastDay(days.at(-5)!), /once the first download is through/);
  day(last);
  assert.equal((await status()).ratingsFrom, last);
  assert.equal(ranks().prices?.ranked, 4000, "the published ones, whole");
  assert.equal(groupsDay(), null);
  for (const symbol of names.slice(20)) db.prepare("INSERT INTO share_counts (symbol, shares, day, why, checked_at) VALUES (?, 1e8, ?, NULL, ?)").run(symbol, last, later);
  await rank();
  assert.equal((await status()).ratingsFrom, null);
  assert.equal(ranks().prices?.ranked, 40);
  assert.equal(groupsDay(), last);
  assert.equal(ranks().grades?.strength?.date, last);
  await pastDay(days.at(-5)!);
});
