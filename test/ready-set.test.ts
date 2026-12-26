import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { download } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { groupHistory } from "../src/server/group-routes.ts";
import { buildGroups, groupRows } from "../src/server/groups.ts";
import { buildMeasures } from "../src/server/measures.ts";
import { knownFile } from "../src/server/ready-files.ts";
import { makersOf, readyFiles, type Night } from "../src/server/ready-set.ts";
import { readBars, readTable, type ShortBars, type ShortTable } from "../src/shared/files.ts";
import type { Groups } from "../src/shared/industry.ts";
import { INDEXES } from "../src/shared/market.ts";
import { LENGTH_FILES, type MarketFile } from "../src/shared/ready.ts";
import type { Bar, History } from "../src/shared/types.ts";

/** 600 weekdays up to Monday, 21 December 2026. */
const DAYS = Array.from({ length: 840 }, (_, i) => new Date(Date.UTC(2026, 11, 21) - (839 - i) * 86_400_000)).filter((d) => d.getUTCDay() % 6).map((d) => d.toISOString().slice(0, 10));
const barsOf = (start: number, days = DAYS): Bar[] => days.map((time, i) => ({ time, open: start + i, high: start + i + 2, low: start + i - 1, close: start + i + 1, volume: 1e6 + i }));
const history = (symbol: string, bars: Bar[]): History => ({ symbol, bars, splits: [], dividends: [], firstTradeDate: DAYS[0]!, fetchedAt: "" });
const symbols = ["AAA", "BRK.B"].map((symbol) => ({ symbol, name: symbol, exchange: "NYSE" }));
/** The indexes were fetched a day later than the stocks. */
const indexes = INDEXES.map(({ symbol }, i) => history(symbol, barsOf(1000 * (i + 1), [...DAYS, "2026-12-22"])));
const night: Night = { symbols, ranks: { grades: null, prices: { ratings: {}, prior: [] } as never }, market: { days: [], expected: 2, complete: true }, reports: { "new-highs": ["AAA"], "volume-leaders": [] }, firstDay: DAYS[300]!, indexes, etfs: [{ symbol: "SPY", name: "SPDR S&P 500", exchange: "NYSE Arca" }] };

test("a night's set has every kind of file, all of one day", async () => {
  await download(["AAA", "BRK.B"], async (symbol) => history(symbol, barsOf(symbol === "AAA" ? 10 : 400)));
  const none = { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null };
  for (const { symbol } of symbols) db.prepare("INSERT INTO companies (symbol, outcome, data, checked_at) VALUES (?, 'ok', ?, 0)").run(symbol, JSON.stringify({ symbol, sic: "3674", industry: "Chips", quarters: [], years: [], shares: 1e6, annual: none }));
  const until = history("^GSPC", barsOf(1000)).bars;
  await buildGroups(symbols.map((s) => s.symbol), until);
  await buildMeasures(symbols, until);
  const files = new Map([...readyFiles(night)].map(({ path, bytes, body }) => {
    const text = gunzipSync(body);
    assert.equal(text.length, bytes);
    return [path, JSON.parse(text.toString())];
  }));
  const { groups, asOf } = files.get("groups") as Groups, [group] = groups;
  assert.deepEqual([groups.length, group!.stocks, asOf], [1, 2, "2026-12-21"]);
  assert.ok(files.has(`group/${group!.symbol}`));
  const some = [...files.keys()].filter((path) => !path.startsWith("period/"));
  assert.deepEqual(some.sort(), ["first", "table", "reports", "market", "groups", `group/${group!.symbol}`, "index/^IXIC", "index/^DJI", "index/^RUT", ...INDEXES.map((i) => `weeks/${i.symbol}`), "stock/AAA", "stock/BRK.B", "splits", "known", "etfs"].sort());
  assert.equal(files.size, some.length + LENGTH_FILES.length);
  assert.deepEqual(readTable(files.get("first") as ShortTable).symbols, ["AAA", "BRK.B"]);
  const { day, indexes: own } = files.get("market") as MarketFile, days = readBars(own["^GSPC"]!);
  assert.deepEqual([day, days.length, days.at(-1)!.time], ["2026-12-21", 504, "2026-12-21"]);
  const weeks = readBars(files.get("weeks/^GSPC") as ShortBars);
  assert.deepEqual([weeks.length > 115, weeks.at(-1)!.close], [true, days.at(-1)!.close]);
  assert.deepEqual(Object.keys(files.get("known").stocks), ["AAA", "BRK.B"]);
  assert.deepEqual(files.get("etfs"), { symbols: ["SPY"], names: ["SPDR S&P 500"], exchanges: ["NYSE Arca"] });
});

test("the ETFs move nothing: every other file is the same to the last byte without them", () => {
  const bytes = (etfs: Night["etfs"]) => [...readyFiles({ ...night, etfs })].filter(({ path }) => path !== "etfs").map(({ path, body }) => [path, body.toString("base64")]);
  const without = bytes([]);
  assert.ok(without.length > 40);
  assert.deepEqual(bytes(night.etfs), without);
  assert.ok(without.every(([, body]) => !gunzipSync(Buffer.from(body!, "base64")).includes('"SPY"')));
});

test("another pass on the same day makes a group's index anew", async () => {
  const { bars } = indexes[0]!, until = bars.slice(0, -1), [group] = groupRows(), before = groupHistory(group!.symbol, until);
  assert.equal(groupHistory(group!.symbol, until), before);
  await buildGroups(symbols.map((s) => s.symbol), until);
  assert.notEqual(groupHistory(group!.symbol, until), before);
});

test("a night that isn't whole makes no set", () => {
  assert.throws(() => [...readyFiles({ ...night, market: { ...night.market, complete: false } })], /aren't all there/);
  assert.throws(() => [...readyFiles({ ...night, indexes: indexes.slice(1) })], /S&P 500 has no price of 2026-12-21/);
  const without = (symbol: string) => ({ ...night, indexes: indexes.map((h) => (h.symbol === symbol ? { ...h, bars: h.bars.slice(0, -2) } : h)) });
  assert.throws(() => makersOf(without("^IXIC")), /Nasdaq Composite has no price of 2026-12-21/);
  // The Dow and the Russell may end a day earlier, but have to be there.
  const { made } = makersOf(without("^DJI")), last = (path: string) => readBars(made.get(path)!() as ShortBars).at(-1)!.time;
  assert.deepEqual([last("index/^DJI"), last("weeks/^DJI"), last("index/^RUT")], ["2026-12-18", "2026-12-18", "2026-12-21"]);
  assert.throws(() => makersOf({ ...night, indexes: indexes.slice(0, 3) }), /Russell 2000 has no price/);
  assert.throws(() => [...readyFiles({ ...night, symbols: symbols.slice(1) })], /1 stocks have a file, and 2/);
});

test("the alerts' file has the means of the latest closes and a year's splits, and no stock that didn't trade", () => {
  const splits = [{ date: "2025-06-02", ratio: 2 }, { date: "2026-06-01", ratio: 4 }], bars = barsOf(0).slice(-60);
  const { stocks } = knownFile("2026-12-21", [{ symbol: "AAA", bars, splits }, { symbol: "HALTED", bars: bars.slice(0, -1), splits: [] }]);
  const last = bars.at(-1)!.close;
  assert.deepEqual(stocks, { AAA: [last, last - 24, null, [["2026-06-01", 4]]] });
});
