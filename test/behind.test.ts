// While the app's own ratings are by the day before, the published ones stand in, but never older ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bar, Period } from "../src/shared/types.ts";

process.env.SEC = "0";
const { db } = await import("../src/server/db.ts");
const { ownRanks, rank, ranks, status, waitForCounts } = await import("../src/server/refresh.ts");
const { groupRows } = await import("../src/server/groups.ts");
const { groupHistory } = await import("../src/server/group-routes.ts");
const { oneStockFile } = await import("../src/server/ready-files.ts");
const { stocksOf } = await import("../src/server/measures.ts");
const { readBars } = await import("../src/shared/files.ts");
const { closedAt, sessionBefore } = await import("../src/shared/calendar.ts");

const NEW = "2026-12-23", OWN = "2026-12-22", OLDER = "2026-12-21", names = Array.from({ length: 40 }, (_, i) => `R${i}`), days = [NEW];
while (days.length < 300) days.unshift(sessionBefore(days[0]!));
const now = closedAt(NEW) + 21 * 60_000, bars = (pace: number, last: string) => days.filter((day) => day <= last).map((time, i): Bar => ({ time, open: 20, high: 21 + pace * i, low: 19, close: 20 + pace * i, volume: 1e6 }));
const keep = (key: string, value: unknown) => db.prepare("INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)").run(key, JSON.stringify(value), now);
const store = (last: string, some = names, fall = 0) => { for (const [i, symbol] of names.entries()) if (some.includes(symbol)) db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at, splits, reading) VALUES (?, 'ok', ?, ?, '[]', 99)").run(symbol, JSON.stringify(bars(i / 100, last).map((b) => (b.time === NEW ? { ...b, close: b.close - fall } : b))), last === NEW ? now : closedAt(last) + 2 * 3_600_000); };
function publish(date: string) {
  const ratings = { prices: { date, ranked: 4000, prior: [], ratings: {} }, grades: { ranks: {}, unrated: {}, strength: { date, combined: {} } } };
  db.prepare("INSERT OR REPLACE INTO published (id, day, built, kinds, ratings) VALUES (1, ?, ?, ?, ?)").run(date, date, JSON.stringify(["companies", "ratings"]), JSON.stringify(ratings));
}

const ENDS = [2023, 2024, 2025, 2026].flatMap((year) => ["03-31", "06-30", "09-30", "12-31"].map((day) => `${year}-${day}`)).slice(0, -1);
const quarters = (pace: number) => ENDS.map((end, i) => ({ end, eps: 1 + pace * i, sales: 1e8 * (1 + pace * i) })) as unknown as Period[];

test("a release older than our own ratings doesn't take their place, and one of the same day or a later one does", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  t.mock.method(Date, "now", () => now);
  keep("symbols:3", names.map((symbol) => ({ symbol, name: `${symbol} Inc.`, exchange: "NYSE" })));
  keep("history:2:^GSPC", { symbol: "^GSPC", bars: bars(0.01, NEW), splits: [], firstTradeDate: null, fetchedAt: "" });
  const annual = { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null };
  for (const [i, symbol] of names.entries()) db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at) VALUES (?, 'ok', 'x', ?, ?)").run(symbol, JSON.stringify({ symbol, sic: "7372", industry: "Software", shares: 1e8, quarters: quarters(1 + i / 50), years: [], annual }), now);
  waitForCounts();
  // The first round was refused: ours are by the day before.
  store(OWN);
  await rank();
  assert.equal(ownRanks()?.prices.date, OWN);
  for (const [date, shown] of [[OLDER, 40], [OWN, 4000], [NEW, 4000]] as const) {
    publish(date);
    assert.equal(ranks().prices?.ranked, shown, date);
    assert.equal((await status()).ratingsFrom, shown === 40 ? null : date);
  }
  // Half of the stocks have the new day, on which they fell: the combined ratings are still those of the day before.
  const combined = () => ownRanks()!.grades.strength!.combined, before = combined(), groups = groupRows();
  assert.ok(Object.values(before).filter((rating) => rating !== null).length > 30);
  store(NEW, names.slice(0, 20), 12);
  await rank();
  assert.deepEqual([ownRanks()?.prices.date, combined()], [OWN, before]);
  assert.deepEqual(groupRows(), groups);
  // Once ours are by the new day they come first.
  store(NEW);
  await rank();
  assert.deepEqual([ranks().prices?.date, ranks().prices?.ranked], [NEW, 40]);
});

test("a group's chart and a stock's file have nothing of a day that is held back", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  t.mock.method(Date, "now", () => now);
  store(NEW, names, 12);
  db.exec("UPDATE prices SET bars = json_set(bars, '$[#-1].partial', json('true'))");
  await rank();
  const [group] = groupRows(), chart = groupHistory(group!.symbol, days.map((time) => ({ time }))).bars;
  assert.equal(chart.at(-1)!.close, chart.at(-2)!.close);
  const file = oneStockFile({ symbol: "R1", name: "R1 Inc.", exchange: "NYSE" }, stocksOf(ranks()), { alike: new Map(), ranks: ranks() } as never)!;
  assert.deepEqual([readBars(file.bars).at(-1)!.time, readBars(file.bars).at(-1)!.partial], [OWN, undefined]);
});
