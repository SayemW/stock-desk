// The closes of all stocks, which come before their whole days on a first start.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closesCount, closesOnly, downloadCloses, wholeFirst } from "../src/server/closes.ts";
import { db } from "../src/server/db.ts";
// Makes the table of the funds.
import "../src/server/owners.ts";
import { measuresBuilder, stocksOf } from "../src/server/measures.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import { barsFrom, isLost, onSessions, readCloses, yearRange } from "../src/shared/closes.ts";
import { MEASURES, overPeriod, pack, priceValues } from "../src/shared/measures.ts";
import type { Bar, Company } from "../src/shared/types.ts";

const DAYS = ["2026-12-23"];
while (DAYS.length < 400) DAYS.unshift(sessionBefore(DAYS[0]!));
const at = (day: string) => closedAt(day) / 1000 - 3600;
const price = (i: number) => Math.round((100 + 20 * Math.sin(i / 15) + i / 10) * 100) / 100;
const entry = (closes: [string, number][], previous?: number) => ({
  meta: { chartPreviousClose: previous ?? 1, firstTradeDate: at("1990-01-02"), regularMarketTime: closedAt("2026-12-23") / 1000, currentTradingPeriod: { regular: { end: closedAt("2026-12-23") / 1000 } } },
  timestamp: closes.map(([day]) => at(day)), indicators: { quote: [{ close: closes.map(([, c]) => c) }] },
});
const all = DAYS.map((day, i): [string, number] => [day, price(i)]);
const answer = (closes: [string, number][], symbols = ["AAA", "BRK-B"]) => ({ spark: { result: symbols.map((symbol) => ({ symbol, response: [entry(closes)] })) } });
const read = (closes: [string, number][]) => readCloses(answer(closes)).get("AAA")!;

test("each close sits on its session, and a day that most stocks lack is lost", () => {
  const without = (day: string) => read(all.filter(([d]) => d !== day)), gap = without("2026-12-22");
  assert.equal(isLost([gap, gap, read(all)], "2026-12-22"), true);
  assert.equal(isLost([gap, read(all), read(all)], "2026-12-22"), false);
  assert.deepEqual(onSessions(gap, DAYS[0]!).close.slice(-3), [price(397), null, price(399)]);
  assert.deepEqual(onSessions(gap, DAYS[0]!, () => 7).days, DAYS);
  const late = read(all.slice(5));
  assert.deepEqual(onSessions(late, DAYS[0]!).close.slice(0, 6), [null, null, null, null, null, price(5)]);
  assert.equal(onSessions({ ...late, firstTrade: DAYS[5]! }, DAYS[0]!).days[0], DAYS[5]);
});

test("the last day is under way by the clock, not by the stock's last trade", () => {
  const early = answer(all), end = closedAt("2026-12-23"), partial = (now: number) => readCloses(early, now).get("AAA")!.partial;
  for (const { response } of early.spark.result) response[0]!.meta.regularMarketTime = end / 1000 - 600;
  assert.equal(partial(end - 1000), true);
  assert.equal(partial(end), false);
});

test("where a close isn't known, nothing that rests on it is a number", () => {
  const { days, close, ...rest } = read(all), index = new Map(all);
  const values = (gap: number) => priceValues(pack(barsFrom({ ...rest, days, close: close.map((c, i) => (i === gap ? null : c)) })), index);
  const right = values(-1), lost = values(398);
  assert.equal(typeof right.change, "number");
  for (const key of ["change", "shortAverages", "longAverages", "average200Rising", "lineOffHigh", "lineHigh"]) {
    assert.notEqual(right[key], null, key);
    assert.ok(lost[key] === null || Number.isNaN(lost[key]), key);
  }
});

test("a change over sessions isn't a number with one of them unknown between, and one over months is", () => {
  const series = pack(barsFrom({ days: DAYS, close: all.map(([, c], i) => (i === 390 ? null : c)), firstTrade: null, partial: false }));
  assert.equal(overPeriod(series, "changeOver", 4, "w"), null);
  assert.equal(typeof overPeriod(series, "changeOver", 5, "d"), "number");
  assert.equal(typeof overPeriod(series, "changeOver", 3, "m"), "number");
});

test("what was before a jump that may be a split isn't known", () => {
  const { close } = read(all.map(([day, c], i) => [day, i < 300 ? c * 10 : c]));
  assert.equal(close[299], null);
  assert.equal(close[300], price(300));
});

test("closes are fetched 20 at a time, a lost day's by the short answer, and the first refusal ends it", async () => {
  const asked: string[] = [], symbols = Array.from({ length: 45 }, (_, i) => `S${i}`);
  const client = (refuse: number) => async (url: string) => {
    asked.push(url);
    if (asked.length === refuse) throw new Error("429");
    const names = new URL(url).searchParams.get("symbols")!.split(","), short = url.includes("range=1d");
    return Response.json(short ? { spark: { result: names.map((symbol) => ({ symbol, response: [entry([all.at(-1)!], price(398))] })) } } : answer(all.filter(([d]) => d !== "2026-12-22"), names));
  };
  assert.equal(await downloadCloses(symbols, { client: client(3) }), "stopped");
  assert.equal([...closesOnly("")].length, 20);
  asked.length = 0;
  assert.equal(await downloadCloses(symbols, { client: client(0) }), "all");
  assert.equal(asked.length, 4, "the first 20 are there already");
  const { bars, firstTrade } = [...closesOnly("")].find(({ symbol }) => symbol === "S0")!;
  assert.deepEqual([bars.length, bars.at(-2)!.close, firstTrade], [400, price(398), "1990-01-02"]);
  db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at) VALUES ('S0', 'ok', '[]', 1)").run();
  assert.equal(closesCount(), 44, "whole days take the closes' place");
  assert.equal([...closesOnly("")].length, 45, "days that came after they were read don't take the stock out of the table");
});

test("from closes comes what whole days give, or nothing", () => {
  const whole = all.map(([time, close]): Bar => ({ time, close, open: close, high: close + 1, low: close - 1, volume: 1e6 })), index = whole;
  const infos = [{ symbol: "AAA", name: "A", exchange: "NYSE" }], ranks = { grades: null, prices: null, groups: new Map() };
  const by = (add: (b: ReturnType<typeof measuresBuilder>) => void) => {
    const builder = measuresBuilder(infos, new Map(), index);
    add(builder);
    return stocksOf(ranks, builder.result());
  };
  const days = by((b) => b.add("AAA", whole)), closes = by((b) => b.addCloses("AAA", barsFrom(read(all)), null));
  assert.equal(closes.value(0, "closesOnly"), true);
  assert.equal(days.value(0, "closesOnly"), null);
  const both = by((b) => { b.add("AAA", whole); b.addCloses("AAA", barsFrom(read(all)), null); });
  assert.equal(both.value(0, "closesOnly"), null, "whole days that were read stay");
  assert.equal(both.value(0, "volume"), days.value(0, "volume"));
  const filled = MEASURES.filter(({ id }) => {
    const value = closes.value(0, id) ?? null;
    if (value !== null) assert.equal(value, days.value(0, id), id);
    return value !== null;
  }).map((m) => m.id);
  for (const id of ["price", "change", "changeOver", "vsAverage", "average200Rising", "lineOffHigh"]) assert.ok(filled.includes(id), id);
  for (const id of ["volume", "avgVolume", "dollarVolume", "offHigh", "aboveLow", "range", "closingRange", "beta", "upDownVolume", "volumeVsAverage"]) assert.equal(closes.value(0, id), null, id);
});

test("closes don't tell of a split, so nothing that rests on a price and the figures of a share is a number", () => {
  const period = (end: string) => ({ end, eps: 1, sales: 1e9, epsChange: 20, salesChange: 10 });
  const company = { symbol: "AAA", shares: 1e8, currency: null, years: [], quarters: ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"].map(period) } as unknown as Company;
  const whole = all.map(([time, close]): Bar => ({ time, close, open: close, high: close, low: close, volume: 1 }));
  const by = (add: (b: ReturnType<typeof measuresBuilder>) => void) => {
    const builder = measuresBuilder([{ symbol: "AAA", name: "A", exchange: "NYSE" }], new Map([["AAA", company]]), whole);
    add(builder);
    return stocksOf({ grades: null, prices: null, groups: new Map() }, builder.result());
  };
  const days = by((b) => b.add("AAA", whole)), closes = by((b) => b.addCloses("AAA", barsFrom(read(all)), null));
  for (const id of ["marketValue", "shares", "priceEarnings", "priceSales"]) {
    assert.equal(typeof days.value(0, id), "number", id);
    assert.equal(closes.value(0, id), null, id);
  }
  for (const id of ["price", "change", "epsChange0"]) assert.equal(closes.value(0, id), days.value(0, id), id);
});

test("whole days come first for the most looked at, then for stocks with a day missing", () => {
  db.exec("DELETE FROM closes");
  const likely = Array.from({ length: 520 }, (_, i) => `W${i}`), save = db.prepare("INSERT INTO closes VALUES (?, ?, 1)");
  const closes = (gap: number) => JSON.stringify({ days: DAYS, close: all.map(([, c], i) => (i === gap ? null : c)), firstTrade: null, partial: false });
  for (const [symbol, gap] of [["W3", 390], ["W505", 50], ["W510", 390], ["W511", -1]] as const) save.run(symbol, closes(gap));
  const order = wholeFirst(likely);
  assert.deepEqual(order.slice(0, 500), likely.slice(0, 500));
  assert.deepEqual(order.slice(500, 503), ["W510", "W500", "W501"], "a gap older than the averages go back doesn't hurry");
  assert.equal(order.length, likely.length);
});

test("with a day of which only the close is known, changes, averages and volume are right, and what needs its range waits", () => {
  const whole = all.map(([time, close]): Bar => ({ time, close, open: close, high: close + 1, low: close - 1, volume: 1e6 }));
  const by = (bars: Bar[], lacking: boolean) => {
    const builder = measuresBuilder([{ symbol: "AAA", name: "A", exchange: "NYSE" }], new Map(), whole);
    builder.add("AAA", bars, lacking ? { high: 140, low: null } : undefined);
    return stocksOf({ grades: null, prices: null, groups: new Map() }, builder.result());
  };
  const days = by(whole, false), known = by(whole.with(-2, { ...whole.at(-2)!, open: 0, high: NaN, low: NaN, volume: 0 }), true);
  for (const id of ["price", "change", "changeOver", "vsAverage", "shortAverages", "average200Rising", "volume", "closingRange", "beta"]) assert.equal(known.value(0, id), days.value(0, id), id);
  assert.equal(known.value(0, "avgVolume"), 1e6, "the mean of the other 49 days");
  for (const id of ["aboveLow", "range"]) assert.equal(known.value(0, id), null, id);
  assert.ok(Math.abs(Number(known.value(0, "offHigh")) - 100 * (price(399) / 140 - 1)) < 1e-9);
  assert.equal(known.value(0, "closesOnly"), true);
});

test("the year's high and low that Yahoo names count only where they fit the closes", () => {
  const { days, close } = read(all), year = "2025-12-23", from = days.indexOf(year), top = Math.max(...(close as number[]).slice(from)), bottom = Math.min(...(close as number[]).slice(from));
  const of = (high: number, low: number, list: (number | null)[] = close) => yearRange({ high, low }, days, list, year);
  assert.deepEqual(of(top + 1, bottom - 1), { high: top + 1, low: bottom - 1 });
  assert.deepEqual(of(top / 2, bottom * 2), { high: null, low: null }, "a close beyond them: not on new shares after a split");
  assert.deepEqual(of(top * 2, bottom / 2), { high: null, low: null }, "or far off for the same reason");
  assert.deepEqual(of(top + 1, bottom - 1, close.with(from, top)), { high: null, low: bottom - 1 }, "the day a year ago may have been the highest, and Yahoo leaves it out");
  assert.deepEqual(of(top + 1, bottom - 1, close.map((c, i) => (i < from + 50 ? null : c))), { high: null, low: null }, "too few closes to tell");
  assert.deepEqual(yearRange({ high: top + 1, low: bottom - 1 }, days.slice(-100), close.slice(-100), year), { high: null, low: null }, "less than a year of trading");
});
