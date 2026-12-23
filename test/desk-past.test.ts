import assert from "node:assert/strict";
import { test } from "node:test";
import { shortBars, shortTable } from "../src/shared/files.ts";
import { shortFigures } from "../src/shared/older-figures.ts";
import type { PastDay } from "../src/shared/past-day.ts";
import type { PastFile } from "../src/shared/ready-past.ts";
import { stockFile, type MarketFile } from "../src/shared/ready.ts";
import type { StockValues, TableValues } from "../src/shared/measure-types.ts";
import type { Bar, Company, Financials, History, Market, Report, Row } from "../src/shared/types.ts";
import { makeDesk, type Scores } from "../src/web/desk.ts";
import { Refused } from "../src/web/own.ts";
import { NotKept } from "../src/web/past-night.ts";

const END = "2026-12-21", DAY = "2026-10-05", UPDATED = `${END}T22:30:00.000Z`;
/** So many days in a row up to the last session, each a dollar higher. */
const bars = (days: number): Bar[] => Array.from({ length: days }, (_, i) => {
  const close = 100 + i;
  return { time: new Date(Date.parse(END) - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10), open: close, high: close + 1, low: close - 1, close, volume: 1000 };
});
const quarter = (end: string, announced: string) => ({ start: "", end, eps: 1, sales: 100, epsChange: 10, salesChange: 5, margin: 1, epsDerived: false, salesDerived: false, announced });
const company: Company = {
  symbol: "OLD", sic: "3674", industry: "Semiconductors", years: [], shares: 1000, counts: [{ from: "2026-05-01", shares: 900 }, { from: "2026-11-01", shares: 1000 }],
  quarters: [quarter("2026-06-30", "2026-07-28"), quarter("2026-09-30", "2026-10-27")],
  annual: { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null },
};
const older = shortFigures({ quarters: [quarter("2026-03-31", "2026-04-28")], years: [] });
const stock = (symbol: string, days: number, own: Company | null) => stockFile({
  updated: UPDATED, symbol, name: symbol, exchange: "NYSE", bars: bars(days), splits: [], dividends: [{ date: "2026-09-01", amount: 1 }, { date: "2026-12-01", amount: 1 }], firstTrade: null,
  company: own, older: own && older, announced: "2026-10-27", strengthBefore: [{ sessions: 5, rating: 99 }] as never, owners: { quarters: [], largest: [] },
  measured: { symbol, name: symbol, values: { price: 829, combined: 91 }, priceDay: END, partial: false, before: null },
});
const market = { days: [{ date: DAY }, { date: END }], expected: 2, complete: true } as unknown as Market;
const files: Record<string, unknown> = {
  market: { day: END, updated: UPDATED, market, indexes: { "^GSPC": shortBars(bars(730)) } } satisfies MarketFile,
  splits: { OLD: [["2026-12-01", 2]] },
  "stock/OLD": stock("OLD", 730, company),
  "stock/NEW": stock("NEW", 30, null),
};
const past: PastFile = {
  table: shortTable({ asOf: DAY, updated: UPDATED, symbols: ["OLD", "GONE"], names: ["Old", "Gone"], columns: {
    priceDay: [DAY, DAY], price: [1504, 50], change: [1, 2], strength12: [88, 12], marketValue: [900_000, null], description: ["Semiconductors", null], avgVolume: [200_000, 200_000], volumeVsAverage: [1, 2], offHigh: [0, -5], "changeOver:12:m": [10, 20],
  } }),
  reports: { "new-highs": ["OLD"], "volume-leaders": [] }, splits: {},
};
function desk(near = false) {
  const days: string[] = [];
  const answer = makeDesk(async (name) => {
    if (!Object.hasOwn(files, name)) throw new Refused(404, "Not found");
    return JSON.parse(JSON.stringify(files[name])) as unknown;
  }, { near, get: async (day) => {
    days.push(day);
    if (day !== DAY) throw new Refused(404, "Not found");
    return JSON.parse(JSON.stringify(past)) as PastFile;
  } });
  return { days, ask: <T>(path: string, payload?: unknown, day: string | null = DAY) => answer(path, payload, day) as Promise<T> };
}

test("a stock ends on the past day, with only what was out by then", async () => {
  const { ask, days } = desk();
  const [prices, index, figures] = await Promise.all([ask<History>("history/OLD"), ask<History>("history/^GSPC"), ask<Financials>("financials/OLD")]);
  assert.deepEqual([prices.bars.at(-1)!.time, index.bars.at(-1)!.time, prices.dividends!.length], [DAY, DAY, 1]);
  // It has older prices than these, although what is left is less than two years.
  assert.equal(prices.older, true);
  assert.deepEqual(figures.quarters.map((q) => q.end), ["2026-03-31", "2026-06-30"]);
  // The same without the older ones, for while those are asked for.
  assert.deepEqual((await ask<Financials>("recent-financials/OLD")).quarters.map((q) => q.end), ["2026-06-30"]);
  // The prices don't wait for the day's file, and don't need it.
  assert.deepEqual(days, []);
  await assert.rejects(ask("history/NEW"), /wasn't traded yet/);
  assert.equal((await ask<{ days: unknown[] }>("market")).days.length, 1);
});

test("its measures, row and ratings are the past day's, with splits since worked in", async () => {
  const { ask, days } = desk();
  const { asOf, values } = await ask<StockValues>("values/OLD");
  assert.deepEqual([asOf, values.price, values.strength12, values.combined], [DAY, 752, 88, null]);
  const row = await ask<Row>("row/OLD");
  assert.deepEqual([row.price, row.marketValue], [752, 900_000]);
  const { day, scores } = await ask<{ day: string; scores: (symbol: string) => Scores }>("scores");
  assert.deepEqual([day, scores("GONE").strength, scores("OLD").combined], [DAY, 12, null]);
  assert.deepEqual(days, [DAY]);
  await assert.rejects(ask("values/NEW"), /no stored prices of NEW by/);
});

test("screens and reports run over the past day, and say what they can't", async () => {
  const { ask } = desk(), over = (n: number) => ({ rules: [{ measure: "changeOver", min: 0, n, unit: "d" }], columns: [] });
  const strong = await ask<{ rows: { symbol: string }[] }>("screen", { rules: [{ measure: "strength12", min: 80 }], columns: ["price"] });
  assert.deepEqual(strong.rows.map((r) => r.symbol), ["OLD"]);
  assert.deepEqual((await ask<Report>("reports/new-highs")).rows.map((r) => r.symbol), ["OLD"]);
  await assert.rejects(ask("reports/top-rated"), /aren't known for past days/);
  await assert.rejects(ask("screen", over(20)), /isn't worked out for 20 days on past days/);
  // At home the server still can.
  await assert.rejects(desk(true).ask("screen", over(20)), NotKept);
  const { rows } = await ask<TableValues>("values", { symbols: ["OLD"], ids: ["price", "changeOver:20:d"] });
  assert.deepEqual([rows[0]!.values.price, rows[0]!.values["changeOver:20:d"] ?? null], [752, null]);
});

test("which day is meant, and one that isn't there", async () => {
  const { ask, days } = desk(), found = await ask<PastDay>("past?day=2026-10-05", undefined, null);
  assert.deepEqual(days, [DAY]);
  assert.deepEqual([found.day, found.before, found.after, found.last], [DAY, "2026-10-04", "2026-10-06", "2026-12-20"]);
  await assert.rejects(ask("past?day=2020-01-01", undefined, null), /can't be shown/);
  await assert.rejects(ask("past?day=soon", undefined, null), /Not a day/);
  // The page stays where it is, and says why.
  await assert.rejects(ask("past?day=2026-10-06", undefined, null), /aren't there/);
  // At home the page goes there at once, and the day is worked out meanwhile.
  const home = desk(true);
  assert.equal((await home.ask<PastDay>("past?day=2026-10-06", undefined, null)).day, "2026-10-06");
  assert.deepEqual(home.days, []);
});
