import assert from "node:assert/strict";
import { test } from "node:test";
import { pastFile } from "../src/server/ready-files.ts";
import { readPast, splitsFile, type PastFile } from "../src/shared/ready-past.ts";
import { fromTable, type Stocks } from "../src/shared/stocks.ts";

const DAY = "2026-09-09", VALUES: Record<string, number | string | null> = { priceDay: DAY, price: 400, change: -1.5, volume: 1000, avgVolume: 2000, shares: 5e6, marketValue: 2e9, combined: null, "vsAverage:150:d": 12, netMargin: 20 };
const stocks: Stocks = { asOf: DAY, updated: "2026-12-21T22:30:00.000Z", symbols: ["AAA", "BBB"], names: ["A", "B"], value: (_, key) => VALUES[key] ?? null, before: () => null };
const reports = { "new-highs": ["BBB"], "volume-leaders": [] };
const file = JSON.parse(JSON.stringify(pastFile(stocks, reports, { AAA: [["2026-10-01", 10]] }))) as PastFile;
const read = (splits: { date: string; ratio: number }[]) => fromTable(readPast(file, splitsFile([{ symbol: "AAA", splits }, { symbol: "BBB", splits: [] }], "2026-01-02")));
const keys = ["price", "volume", "avgVolume", "shares", "marketValue", "change", "vsAverage:150:d"];

test("a past day names its stocks, and what isn't known of it for any takes no room", () => {
  assert.deepEqual([file.table.symbols, file.reports], [["AAA", "BBB"], reports]);
  assert.equal("combined" in file.table.columns, false);
  assert.equal("vsAverage:150:d" in file.table.columns, true);
});

test("a day from when the margin was still the fiscal year's shows none", () => {
  const { marginOf, ...older } = file, marginIn = (past: PastFile) => fromTable(readPast(past, {})).value(0, "netMargin");
  assert.equal(marginOf, "quarter");
  assert.equal(marginIn(file), 20);
  assert.equal(marginIn(older) ?? null, null);
  assert.equal(fromTable(readPast(older, {})).value(0, "change"), -1.5);
});

test("splits since the file was made are worked in, and those before it are in it already", () => {
  const old = { date: "2026-10-01", ratio: 10 }, later = [{ date: "2027-01-04", ratio: 4 }, { date: "2027-02-01", ratio: 0.5 }];
  assert.deepEqual(keys.map((key) => read([old]).value(0, key)), [400, 1000, 2000, 5e6, 2e9, -1.5, 12]);
  const split = read([old, ...later]);
  assert.deepEqual(keys.map((key) => split.value(0, key)), [200, 2000, 4000, 1e7, 2e9, -1.5, 12]);
  assert.equal(split.value(1, "price"), 400);
});

test("a split that was learned of late, or put right since, is worked in too", () => {
  const known = { date: "2026-10-01", ratio: 10 };
  assert.equal(read([known, { date: "2026-10-05", ratio: 4 }]).value(0, "price"), 100);
  assert.equal(read([{ ...known, ratio: 5 }]).value(0, "price"), 800);
  assert.equal(read([]).value(0, "volume"), 100);
  assert.equal(read([known, { date: "2026-03-02", ratio: 2 }]).value(0, "price"), 400);
});

test("the list of splits begins after the first past day", () => {
  assert.deepEqual(splitsFile([{ symbol: "AAA", splits: [{ date: "2026-01-02", ratio: 2 }, { date: "2026-01-05", ratio: 3 }] }, { symbol: "BBB", splits: [] }], "2026-01-02"), { AAA: [["2026-01-05", 3]] });
});
