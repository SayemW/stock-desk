import assert from "node:assert/strict";
import { test } from "node:test";
import { groupIndexes, indexChange, type Holding } from "../src/shared/group-index.ts";
import { themes } from "../src/shared/groupings.ts";
import { bestFirst, groupSymbol, isGroup, ofSector, placesOf, readStocksOf, stocksOfGroup, stocksOfSector, type GroupRow, type StockRow } from "../src/shared/industry.ts";
import { sectorOf } from "../src/shared/sectors.ts";
import { readAddress } from "../src/web/past.ts";
import { placeLines, summary } from "../src/web/industry-panel.ts";

const stock = (symbol: string, values: StockRow["values"]): StockRow => ({ symbol, name: symbol, values });
const group = (name: string, more: Partial<GroupRow> = {}): GroupRow => ({
  symbol: groupSymbol(name), name, sector: sectorOf(name), rank: 1, rating: 99, weekAgo: 1, quarterAgo: 1, change: 0, yearChange: 0,
  halfYearChange: 0, stocks: 3, marketValue: 1e9, newHighs: 0, newLows: 0, ...more,
});

test("a stock's place counts those that are better, equals share one, and letters go by their order", () => {
  const rows = [
    stock("A", { earnings: 90, pressure: "B+", business: null }), stock("B", { earnings: 95, pressure: "A-", business: "A" }),
    stock("C", { earnings: 90, pressure: "B+", business: "E" }), stock("D", { earnings: null, pressure: "B", business: "C" }),
  ];
  const places = Object.fromEntries(placesOf("A", rows).map(({ measure, place, of }) => [measure, [place, of]]));
  assert.deepEqual(places, { earnings: [2, 3], strength12: [null, 0], pressure: [2, 4], business: [null, 3], combined: [null, 0] });
  assert.deepEqual(placeLines(placesOf("A", rows)).slice(0, 2), [["EPS Rating", "2 of 3"], ["RS Rating", "—"]]);
});

test("a group's stocks come with the best Composite first, and those without one last", () => {
  const rows = [stock("NONE", { strength12: 99 }), stock("LOW", { combined: 0 }), stock("B", { combined: 80, strength12: 70 }), stock("A", { combined: 80, strength12: 70 }), stock("C", { combined: 80, strength12: 90 })];
  assert.deepEqual(bestFirst(rows).map((r) => r.symbol), ["C", "A", "B", "LOW", "NONE"]);
});

test("every theme is in one sector, and every group has a symbol of its own that an address can hold", () => {
  const names = [...themes()].flatMap((name) => [name, `${name}: large`, `${name}: smaller`]);
  for (const name of names) assert.notEqual(sectorOf(name), "", name);
  assert.equal(new Set(names.map(groupSymbol)).size, names.length);
  for (const name of names) assert.equal(readAddress(`#${groupSymbol(name)}`).symbol, groupSymbol(name));
  assert.ok(isGroup(groupSymbol("Chips: large")));
  assert.deepEqual(["^GSPC", "GE", "G"].map(isGroup), [false, false, false]);
});

test("a sector's groups come best first, those not ranked last", () => {
  const groups = [group("Chips", { rank: 9 }), group("Banks", { rank: 1 }), group("Data storage", { rank: null }), group("Software", { rank: 2 })];
  assert.deepEqual(ofSector(groups, "Technology").map((g) => g.name), ["Software", "Chips", "Data storage"]);
  assert.deepEqual(summary(groups[2]!, 3)[0], ["Rank", "Too few stocks"]);
  assert.deepEqual(summary(group("Chips", { rank: 9, marketValue: null }), 133).slice(0, 3), [["Rank", "9 of 133"], ["Group RS Rating", "99"], ["Market value", "—"]]);
});

test("the reports of a group's and a sector's stocks are told from the others", () => {
  assert.deepEqual(readStocksOf(stocksOfGroup("Chips: large")), { kind: "group", name: "Chips: large" });
  assert.deepEqual(readStocksOf(stocksOfSector("Energy")), { kind: "sector", name: "Energy" });
  for (const other of ["top-rated", "screen:1", "group:", ""]) assert.equal(readStocksOf(other), null);
});

test("an index's change needs a day to start from and three stocks", () => {
  const holding = (industry: string): Holding => ({ industry, counts: [{ from: "", shares: 1 }], part: 1, close: Float64Array.from([10, 11, 12.1]), first: 0 });
  const indexes = groupIndexes([..."GGG", ..."TT"].map(holding), ["2026-12-31", "2027-01-04", "2027-01-05"]);
  const index = indexes.get("G")!;
  assert.deepEqual([indexChange(index, 1, 2), indexChange(index, 0, 2)].map((x) => +x!.toFixed(6)), [10, 21]);
  assert.equal(indexChange(index, -1, 2), null);
  assert.equal(indexChange(indexes.get("T")!, 1, 2), null);
});
