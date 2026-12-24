import assert from "node:assert/strict";
import { test } from "node:test";
import { takeAdjusted } from "../src/server/adjusted-release.ts";
import { download } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { ownersOf, storeOwners } from "../src/server/owners.ts";
import { firstTable, lengthTable, marketFile, restTable, stockFiles } from "../src/server/ready-files.ts";
import { lookAt } from "../src/server/ready-look.ts";
import { readBars, readTable, shortBars } from "../src/shared/files.ts";
import { MEASURES, parseKey, ruleKey } from "../src/shared/measures.ts";
import { shortFigures } from "../src/shared/older-figures.ts";
import { financialsOf, historyOf, LENGTH_FILES, lengthName, type StockFile } from "../src/shared/ready.ts";
import { fromTable, otherName, type Stocks } from "../src/shared/stocks.ts";
import { TREND_REPORTS } from "../src/shared/trend-reports.ts";
import type { Bar, History, Period } from "../src/shared/types.ts";
import { NOT_KNOWN } from "../src/shared/volume.ts";

const bars: Bar[] = ["2026-12-17", "2026-12-18", "2026-12-21"].map((time, i) => ({ time, open: 10 + i, high: 11.5 + i, low: 9.25 + i, close: 10.1234 + i, volume: 1000 * i }));
const stored: History = { symbol: "AAA", bars, splits: [{ date: "2026-12-18", ratio: 4 }], dividends: [{ date: "2026-12-17", amount: 0.21 }], firstTradeDate: "2026-12-17", fetchedAt: "now" };
const INFOS = ["AAA", "GONE"].map((symbol) => ({ symbol, name: `${symbol} Inc.`, exchange: "NYSE" }));

test("a stock's history comes back from its file as it was stored, and a stock without prices has no file", async () => {
  await download(["AAA"], async () => stored);
  const prior = [{ date: "2026-12-14", ranks: { AAA: 88 } }, { date: null, ranks: {} }, { date: "2026-11-20", ranks: {} }];
  const files = [...stockFiles(INFOS, stocks, { grades: null, prices: { prior } as never })];
  assert.deepEqual(files.map((f) => f.symbol), ["AAA"]);
  const file = JSON.parse(JSON.stringify(files[0])) as (typeof files)[0];
  assert.deepEqual(historyOf(file, "now"), stored);
  assert.deepEqual([file.name, file.strengthBefore], ["AAA Inc.", [{ date: "2026-12-14", rank: 88 }, { date: "2026-11-20", rank: null }]]);
  assert.deepEqual([file.measured.values.price, file.measured.priceDay], [5, "2026-12-21"]);
  assert.match(financialsOf(file)!.note!, /no figures/);
});

test("an opening price that isn't known doesn't come out as 0", async () => {
  await download(["AAA"], async () => ({ ...stored, bars: bars.with(-1, { ...bars.at(-1)!, open: 0 }) }), { since: Date.now() + 1000 });
  const [file] = stockFiles(INFOS, stocks, { grades: null, prices: null });
  assert.deepEqual(historyOf(JSON.parse(JSON.stringify(file)) as typeof file & object, "").bars, bars.with(-1, { ...bars.at(-1)!, open: NaN }));
});

test("a stock's file has the earnings that the table goes by, in the older quarters too, and the log says where one lacks them", async () => {
  await download(["AAA"], async () => ({ ...stored, splits: [] }), { since: Date.now() + 2000 });
  const period = (end: string, eps: number): Period => ({ start: "", end, eps, epsChange: -33.3, sales: 100, salesChange: 5, margin: 1, epsDerived: false, salesDerived: false, announced: null });
  const company = { symbol: "AAA", sic: "", industry: "", quarters: [period("2026-09-26", 0.6)], years: [period("2025-12-27", 2)], shares: 1, annual: {} };
  const older = shortFigures({ quarters: [period("2024-06-29", 0.3), period("2024-09-28", 0.9)], years: [], missing: [] });
  db.prepare("INSERT INTO companies (symbol, outcome, data, checked_at, older) VALUES ('AAA', 'ok', ?, ?, ?)").run(JSON.stringify(company), Date.now(), JSON.stringify(older));
  const said = (end: string, now: number, before: number) => [end, "2026-10-30", now, before, "https://www.sec.gov/Archives/edgar/data/1/a.htm"];
  takeAdjusted({ AAA: { asOf: "2026-12-21", splits: [], quarters: [said("2026-09-26", 0.52, 0.23)], older: [said("2024-09-28", 0.17, 0.41)], years: [said("2025-12-27", 1.1, 1)], growth: null } });
  const byAdjusted: Stocks = { ...stocks, value: (i, key) => (key === "official:epsChange0" ? -33.3 : key.startsWith("official:") ? undefined : stocks.value(i, key)) };
  const [made] = [...stockFiles(INFOS, byAdjusted, { grades: null, prices: null })], file = JSON.parse(JSON.stringify(made)) as StockFile;
  const { quarters, years } = financialsOf(file)!;
  assert.deepEqual([...quarters, ...years].map((p) => [p.eps, p.epsChange && Math.round(p.epsChange), p.adjusted?.before, p.adjusted?.eps]), [[0.3, -33, undefined, undefined], [0.17, -59, 0.41, 0.9], [0.52, 126, 0.23, 0.6], [1.1, 10, 1, 2]]);
  const good = lookAt("2026-12-21"), bad = lookAt("2026-12-21");
  good.see(file);
  bad.see({ ...file, company: company as never, bars: shortBars(bars.with(-1, { ...bars.at(-1)!, volume: NOT_KNOWN })) });
  assert.deepEqual([good.isWrong(), bad.isWrong()], [false, true]);
  assert.deepEqual([good.isLate(), bad.isLate()], [false, true]);
  // One stock in a hundred is what a settled night leaves over.
  for (let i = 0; i < 99; i++) bad.see(file);
  assert.equal(bad.isLate(), false);
  assert.match(bad.lines().join("; "), /table: 1 stocks; without them in their own file: 1 \(AAA\); Without the volume of 2026-12-21: 1 of 1 stocks \(AAA\)/);
  assert.match(good.lines().join("; "), /own file: 0; Without the volume of 2026-12-21: 0 of 1 stocks$/);
});

test("dividends that weren't fetched aren't none", async () => {
  await download(["AAA"], async () => ({ ...stored, dividends: undefined }), { since: Date.now() + 1000 });
  const [file] = stockFiles(INFOS, stocks, { grades: null, prices: null });
  assert.equal("dividends" in historyOf(file!, "now"), false);
});

test("the market's file has as many days of the indexes as asked for", () => {
  const file = marketFile({ day: "2026-12-21", updated: null }, { days: [], expected: 1, complete: true }, [{ ...stored, symbol: "^GSPC" }], 2);
  assert.deepEqual(readBars(file.indexes["^GSPC"]!), bars.slice(1));
});

test("a length has one file, however it's asked for, and one that nobody made has none", () => {
  assert.deepEqual(["changeOver", "changeOver:4:w", "changeOver:20:d"].map(lengthName), Array(3).fill("changeOver-20d"));
  assert.deepEqual(["changeOver:12:m", "changeOver:37:d", "price", "nothing"].map(lengthName), ["changeOver-12m", null, null, null]);
  for (const { name, key } of LENGTH_FILES) assert.deepEqual([lengthName(key), parseKey(key) !== null], [name, true]);
});

/** Two stocks, of which the second's company hasn't been read; a measure's value is told by its key. */
const stocks: Stocks = {
  asOf: "2026-12-21", updated: "2026-12-21T22:30:00.000Z", symbols: ["AAA", "BBB"], names: ["A", "B"],
  value: (i, key) => (key === "priceDay" ? "2026-12-21" : key === "epsChange0" && i ? undefined : key.length + i),
  before: (i) => (i ? null : { day: "2026-12-21", close: 5, ranges: 1.25, fifty: null }),
};

test("the first table and the rest together have every measure, and only the first names the stocks", () => {
  const first = readTable(firstTable(stocks)), rest = readTable(restTable(stocks));
  assert.deepEqual([first.symbols, rest.symbols, rest.names, rest.updated], [stocks.symbols, [], [], first.updated]);
  assert.deepEqual(Object.keys(first.columns).filter((key) => key in rest.columns), []);
  assert.deepEqual(first.columns.companyRead, [true, false]);
  const both = fromTable({ ...first, columns: { ...first.columns, ...rest.columns } });
  for (const { id } of MEASURES) assert.deepEqual([both.value(0, id), both.value(1, id)], id === "epsChange0" ? [10, both.value(1, id)] : [id.length, id.length + 1], id);
  assert.deepEqual([both.before(0), both.before(1)], [stocks.before(0), null]);
});

test("no column is there twice under two names, and what reports go by has an answer all the same", () => {
  const { columns } = restTable({ ...stocks, value: (i, key) => (key.startsWith("official:") ? undefined : stocks.value(i, key)) });
  for (const key of Object.keys(columns)) { const other = otherName(key); assert.ok(other === null || !(other in columns), key); }
  const both = fromTable({ ...readTable(firstTable(stocks)), columns: { ...readTable(firstTable(stocks)).columns, ...readTable({ ...restTable(stocks), columns }).columns } });
  for (const key of Object.values(TREND_REPORTS).flatMap(({ rules }) => rules.map(ruleKey))) assert.notEqual(both.value(0, key), undefined, key);
});

test("official values come back for the stocks that have some, also where there is none by official earnings", () => {
  const official: Record<string, (number | null)[]> = { "official:epsChange0": [12.5, 0], "official:priceEarnings": [0, null] }; // 0 stands for none
  const some: Stocks = { ...stocks, value: (i, key) => (key.startsWith("official:") ? (official[key]?.[i] === 0 ? undefined : official[key]?.[i]) : stocks.value(i, key)) };
  const first = firstTable(some), rest = restTable(some);
  assert.deepEqual(Object.keys({ ...first.columns, ...rest.columns }).filter((key) => key.startsWith("official:")), Object.keys(official));
  const both = fromTable({ ...readTable(first), columns: { ...readTable(first).columns, ...readTable(rest).columns } });
  for (const key of Object.keys(official)) assert.deepEqual([both.value(0, key), both.value(1, key)], [some.value(0, key), some.value(1, key)], key);
});

test("a length's table has that alone, and stocks without the day of their price make none", () => {
  assert.deepEqual(lengthTable(stocks, "changeOver:3:m").columns, { "changeOver:3:m": [14, 15] });
  assert.throws(() => firstTable({ ...stocks, value: () => null }), /day of its price/);
});

test("a stock's file has its owners as the panel shows them", async () => {
  await download(["AAA"], async () => stored);
  storeOwners({ quarters: [{ day: "2026-09-30", funds: 9000 }], stocks: { AAA: { funds: [12], shares: [[0, 500, 0]], largest: [["A Fund", 0, [500], 1.5]] } } }, "a");
  const [file] = stockFiles(INFOS, stocks, { grades: null, prices: null });
  assert.deepEqual(file!.owners, ownersOf("AAA", ["AAA"]));
  assert.deepEqual([file!.owners.quarters[0]!.funds, file!.owners.largest[0]!.name], [12, "A Fund"]);
});
