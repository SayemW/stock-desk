// An answer with a stock's last days alone, as Yahoo gave of some that had just split, isn't its history.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import { isCut } from "../src/shared/catch-up.ts";
import type { ChartAnswer } from "../src/shared/yahoo-chart.ts";

const { barsOf, download } = await import("../src/server/bulk.ts");
const { db } = await import("../src/server/db.ts");
const { rawRecent, recentHistory } = await import("../src/server/yahoo.ts");
const DAYS = ["2026-12-23"];
while (DAYS.length < 30) DAYS.unshift(sessionBefore(DAYS[0]!));
const answer = (days: string[], first: string): ChartAnswer => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "America/New_York", firstTradeDate: Date.parse(`${first}T14:30:00Z`) / 1000 },
  timestamp: days.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000),
  indicators: { quote: [{ open: days.map(() => 5), high: days.map(() => 5), low: days.map(() => 5), close: days.map(() => 5), volume: days.map(() => 100) }] },
}] } });

test("fewer days than are kept, beginning long after the first day of trading, are cut short", () => {
  const some = (n: number) => Array.from({ length: n }, () => ({ time: "2026-12-23" }));
  assert.deepEqual([isCut(some(1), "2020-01-02"), isCut(some(504), "2020-01-02"), isCut(some(505), "2020-01-02")], [true, true, false]);
  assert.deepEqual([isCut(some(1), "2026-12-15"), isCut(some(1), null), isCut(some(1), ""), isCut([], "2020-01-02")], [false, false, false, false]);
});

test("it's asked for once more by its dates, and what was stored stays where that is cut, too", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: closedAt("2026-12-23") + 7_200_000 });
  const asked: string[] = [];
  let byDates = answer(DAYS, DAYS[0]!);
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const by = new URL(String(url)).searchParams, range = by.get("range") ?? new Date(Number(by.get("period1")) * 1000).toISOString().slice(0, 10);
    asked.push(range);
    return Response.json(range === "5y" ? answer(DAYS.slice(-1), "2020-01-02") : byDates);
  });
  assert.equal((await recentHistory("FLD")).bars.length, 30);
  assert.deepEqual(asked, ["5y", "2021-12-23"]);
  await download(["FLD"], (symbol) => recentHistory(symbol));
  byDates = answer(DAYS.slice(-2), "2020-01-02");
  await assert.rejects(rawRecent("FLD"), /Only the days since 2026-12-22 came for FLD/);
  await download(["FLD"], (symbol) => recentHistory(symbol), { since: Date.now() + 1 });
  assert.deepEqual([barsOf("FLD").length, db.prepare("SELECT outcome FROM prices WHERE symbol = 'FLD'").get()!.outcome], [30, "failed"]);
});
