// An answer with a stock's last days alone, as Yahoo gave of some that had just split, isn't its history.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import { hasOlder, isCut } from "../src/shared/catch-up.ts";
import { KEPT } from "../src/shared/past-day.ts";
import type { ChartAnswer } from "../src/shared/yahoo-chart.ts";

const { cut } = await import("../scripts/history-cut.ts");
const { barsOf, download, keptPrices, saveBars, saveHistory, storedExtras, storedHistory } = await import("../src/server/bulk.ts");
const { db } = await import("../src/server/db.ts");
const { history, rawRecent, recentHistory } = await import("../src/server/yahoo.ts");
const DAYS = ["2026-12-23"];
while (DAYS.length < 30) DAYS.unshift(sessionBefore(DAYS[0]!));
const answer = (days: string[], first: string, price = 5, previous?: number): ChartAnswer => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "America/New_York", firstTradeDate: Date.parse(`${first}T14:30:00Z`) / 1000, chartPreviousClose: previous },
  timestamp: days.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000),
  indicators: { quote: [{ open: days.map(() => price), high: days.map(() => price), low: days.map(() => price), close: days.map(() => price), volume: days.map(() => 100) }] },
}] } });

test("fewer days than are kept, beginning long after the first day of trading, are cut short", () => {
  const some = (n: number) => Array.from({ length: n }, () => ({ time: "2026-12-23" }));
  assert.deepEqual([isCut(some(1), "2020-01-02"), isCut(some(494), "2020-01-02"), isCut(some(495), "2020-01-02"), isCut(some(505), "2020-01-02")], [true, true, false, false]);
  assert.deepEqual([isCut(some(1), "2026-12-15"), isCut(some(1), null), isCut(some(1), ""), isCut([], "2020-01-02")], [false, false, false, false]);
});

test("a history that a rehearsal takes the last day off isn't cut short", () => {
  const all = ["2026-12-24"];
  while (all.length < KEPT) all.unshift(sessionBefore(all[0]!));
  const stock = { bars: all.map((time) => ({ time, open: 5, high: 5, low: 5, close: 5, volume: 100 })), splits: [], dividends: [], firstTrade: "2020-01-02", whole: "2026-12-24" };
  const { bars } = cut({ made: "2026-12-24T22:00", day: "2026-12-24", whole: new Map([["KO", stock]]), beside: {} }).stocks.get("KO")!;
  assert.deepEqual([bars.length, isCut(bars, stock.firstTrade)], [KEPT - 1, false]);
});

test("the days that a cut answer lacks are known only where the stored ones begin earlier and are of these days", () => {
  const from = (first: string, last: string) => [{ time: first }, { time: last }], now = from("2026-11-20", "2026-12-24");
  assert.deepEqual([hasOlder(from("2024-12-20", "2026-12-23"), now), hasOlder(from("2024-12-20", "2026-12-14"), now)], [true, true]);
  assert.equal(hasOlder(from("2024-12-20", "2026-12-11"), now), false, "it hasn't had a new day for too long");
  assert.deepEqual([hasOlder(from("2026-11-20", "2026-12-23"), now), hasOlder([], now)], [false, false]);
});

test("a stock of which Yahoo has only the last days for good goes on with those", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: closedAt("2026-12-23") + 7_200_000 });
  let asked = 0;
  t.mock.method(globalThis, "fetch", async () => { asked++; return Response.json(answer(DAYS.slice(-20), "2004-01-02")); });
  assert.equal((await rawRecent("SVA")).bars.length, 20, "nothing is stored");
  assert.equal(asked, 2, "the second time by its dates");
  const before = await rawRecent("SVA"), { bars } = await rawRecent("SVA", { ...before, bars: before.bars.slice(0, -1) });
  assert.equal(bars.at(-1)!.time, "2026-12-23");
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
  await assert.rejects(rawRecent("FLD", keptPrices("FLD")), /Only the days since 2026-12-22 came for FLD/);
  await download(["FLD"], (symbol) => recentHistory(symbol, keptPrices(symbol)), { since: Date.now() + 1 });
  assert.deepEqual([barsOf("FLD").length, db.prepare("SELECT outcome FROM prices WHERE symbol = 'FLD'").get()!.outcome], [30, "failed"]);
});

test("a chart gets its older days from the stored ones, on the shares of the day that came, or shows that day alone", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: closedAt("2026-12-23") + 7_200_000 });
  const store = (symbol: string) => db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at, splits, dividends, first_trade) VALUES (?, 'ok', ?, 1, '[]', '[]', '2020-01-02')")
    .run(symbol, JSON.stringify(Array.from({ length: 505 }, (_, i) => i).reduce<string[]>((days) => [sessionBefore(days[0]!), ...days], ["2026-12-23"]).slice(0, -1).map((time) => ({ time, open: 5, high: 5, low: 5, close: 5, volume: 100 }))));
  // The price of the day, and the close before it as Yahoo names it that day.
  const now: Record<string, [number, number]> = { SAME: [5.1, 5], REV: [50, 50], ODD: [5.1, 4.2], NONE: [5, 5] };
  t.mock.method(globalThis, "fetch", async (url: string | URL) => Response.json(answer(DAYS.slice(-1), "2020-01-02", ...now[new URL(String(url)).pathname.split("/").at(-1)!]!)));
  for (const symbol of ["SAME", "REV", "ODD"]) store(symbol);
  const look = async (symbol: string) => { const { bars } = await history(symbol); return [bars.length, bars.at(-2)?.close, bars.at(-1)!.close]; };
  assert.deepEqual(await look("SAME"), [506, 5, 5.1]);
  assert.deepEqual(await look("REV"), [506, 50, 50], "one for ten that morning");
  assert.deepEqual(await look("ODD"), [1, undefined, 5.1], "neither the close before nor a jump");
  assert.deepEqual(await look("NONE"), [1, undefined, 5], "nothing is stored");
});

// Its day is later than the others', as requests are spaced by a clock that mustn't go back.
test("a chart opened during trading doesn't keep the price of noon when a cut answer has the whole day", async (t) => {
  const close = closedAt("2026-12-28"), days: string[] = ["2026-12-28"];
  while (days.length < 505) days.unshift(sessionBefore(days[0]!));
  t.mock.timers.enable({ apis: ["Date"], now: close - 3 * 3_600_000 });
  let isOver = false;
  t.mock.method(globalThis, "fetch", async () => {
    const given = isOver ? answer(["2026-12-28"], "2020-01-02", 5.4, 5.1) : answer(days, "2020-01-02", 5.1);
    Object.assign(given.chart.result![0]!.meta, { currentTradingPeriod: { regular: { end: close / 1000 } } });
    return Response.json(given);
  });
  const last = async () => { const { bars } = await history("NOON"); return [bars.length, bars.at(-1)!.close, !!bars.at(-1)!.partial]; };
  assert.deepEqual(await last(), [505, 5.1, true]);
  isOver = true;
  t.mock.timers.setTime(close + 7_200_000);
  assert.deepEqual(await last(), [505, 5.4, false]);
  assert.equal((await history("NOON")).wasCut, true);
});

test("that a stock came cut short is stored and in its file, until it comes whole or has a later day", () => {
  const some = (more: object) => ({ symbol: "EVE", bars: [{ time: "2026-12-23", open: 5, high: 5, low: 5, close: 5, volume: 100 }], splits: [], firstTradeDate: "2020-01-02", fetchedAt: "", ...more });
  const marks = () => [storedHistory("EVE")!.wasCut, storedExtras().get("EVE")!.wasCut];
  saveHistory(some({ wasCut: true }));
  assert.deepEqual(marks(), [true, true]);
  saveHistory(some({}));
  assert.deepEqual(marks(), [undefined, undefined]);
  saveHistory(some({ wasCut: true }));
  saveBars("EVE", some({}).bars);
  assert.deepEqual(marks(), [undefined, undefined]);
});

/** A stock on the day of its split, one for fifteen: `stored` days are stored, and of today comes what `now` says. Each look is some hours after the last. */
function onSplitDay(t: TestContext, symbol: string, day: string, stored: number) {
  const close = closedAt(day), days = [sessionBefore(day)], now = { price: 0.2, isWhole: false };
  while (days.length < 3000) days.unshift(sessionBefore(days[0]!));
  db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, dividends, first_trade) VALUES (?, 'ok', ?, 1, '[]', '[]', '2010-01-04')")
    .run(symbol, JSON.stringify(days.slice(-stored).map((time) => ({ time, open: 0.2, high: 0.2, low: 0.2, close: 0.2, volume: 1500 }))));
  t.mock.timers.enable({ apis: ["Date"], now: close - 20 * 3_600_000 });
  t.mock.method(globalThis, "fetch", async () => {
    const given = now.isWhole ? answer(days, "2010-01-04", now.price, 0.2) : answer([day], "2010-01-04", now.price, 3), [result] = given.chart.result!;
    Object.assign(result!.meta, { currentTradingPeriod: { regular: { end: close / 1000 } } });
    const split = { date: Date.parse(`${day}T14:30:00Z`) / 1000, numerator: 1, denominator: 15 };
    if (!now.isWhole) Object.assign(result!, { events: { splits: { one: split } } });
    return Response.json(given);
  });
  return async (hours: number, price: number, isWhole = false) => {
    Object.assign(now, { price, isWhole });
    t.mock.timers.setTime(close + hours * 3_600_000);
    const { bars, splits } = await history(symbol);
    return [bars.length, bars[0]!.close, bars.at(-2)!.close, bars.at(-1)!.close, !!bars.at(-1)!.partial, splits.length];
  };
}

// The days of these two are later than the others' too.
test("on the day of a split a chart has its older days while there is trading, and today's newer price at the next look", async (t) => {
  const look = onSplitDay(t, "TODAY", "2026-12-29", 505);
  assert.deepEqual(await look(-3, 2.9), [506, 3, 3, 2.9, true, 1], "one for fifteen");
  assert.deepEqual(await look(-2, 3.1), [506, 3, 3, 3.1, true, 1], "nothing is divided twice");
  assert.deepEqual([barsOf("TODAY").length, barsOf("TODAY").at(-1)!.close], [505, 0.2], "the day that is still trading isn't stored");
});

test("a chart longer than what is stored keeps all its days on the day of a split, on the new shares", async (t) => {
  const look = onSplitDay(t, "LONG", "2026-12-30", 505);
  assert.deepEqual(await look(-20, 0.2, true), [3000, 0.2, 0.2, 0.2, false, 0], "the evening before");
  for (const [hours, price] of [[-3, 2.9], [-2, 3.1], [2, 3.2], [3, 3.2]] as const)
    assert.deepEqual(await look(hours, price), [3001, 3, 3, price, hours < 0, 1], `${hours} hours from the close`);
});
