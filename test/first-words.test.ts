import assert from "node:assert/strict";
import { test } from "node:test";
import { firstWords } from "../src/shared/first-words.ts";
import { MEASURES } from "../src/shared/measures.ts";
import { screen, values, type Stocks } from "../src/shared/stocks.ts";
import { stillComing } from "../src/web/still-coming.ts";
import { columns, earnedOf, first, fill } from "../src/web/table-cells.ts";

test("the bar says what works already and what is still coming", () => {
  const filling = { closes: 2400, days: 12, of: 5913, minutes: null };
  assert.equal(firstWords({ ...filling, phase: "closes" }).textContent, "First start: closing prices, 2,400 of 5,913 stocks");
  assert.equal(firstWords({ phase: "days", closes: 5870, days: 1240, of: 5913, minutes: 33 }).textContent, "Prices of 5,870 stocks ready. Volume, highs and lows: 1,240 of 5,913, 33 min left");
});

/** One stock with its full days, one with its closes, and one that has no such figure. */
const columnsOf: Record<string, unknown[]> = { priceDay: ["2026-12-23", "2026-12-23", "2026-12-23"], price: [10, 20, 30], avgVolume: [5e5, null, null], closesOnly: [undefined, true, undefined] };
const stocks = { asOf: "2026-12-23", updated: null, symbols: ["A", "B", "C"], names: ["A", "B", "C"], value: (i: number, key: string) => columnsOf[key]?.[i], before: () => null } as Stocks;

test("a screen says how many stocks have only closes, and each row says it of its own", () => {
  const found = screen(stocks, { rules: [{ measure: "avgVolume", min: 1 }], columns: [] });
  assert.deepEqual([found.total, found.waiting, found.rows.map((r) => r.symbol)], [3, [1], ["A"]]);
  assert.equal(stillComing({ total: 5913, waiting: [2, 4673] }, [{ measure: "price", min: 5 }, { measure: "avgVolume", min: 1 }]), "Not complete yet: “Avg vol 50 days” is there for 1,240 of 5,913 stocks");
  assert.equal(stillComing({ total: 3, waiting: [0] }, [{ measure: "price", min: 5 }]), "");
  assert.deepEqual(screen(stocks, { rules: [{ measure: "priceEarnings", max: 20 }, { measure: "epsGrowth", min: 1 }], columns: [] }).waiting, [1, 0]);
  assert.deepEqual(values(stocks, { symbols: ["A", "B"], ids: ["price"] }).rows.map((r) => r.closesOnly), [undefined, true]);
});

test("a dash says that it's still loading only where the figure is on its way", () => {
  const [volume, rank, price] = columns(["avgVolume", "groupRank", "price"]) as ReturnType<typeof columns>;
  const said = (row: object, column: typeof volume) => {
    const cell = { classList: { add() {}, remove() {} } } as unknown as HTMLTableCellElement;
    fill(cell, column!, null, earnedOf({ symbol: "B", ...row }, column!.key));
    return [cell.textContent, cell.title];
  };
  assert.deepEqual(said({ closesOnly: true }, volume), ["—", "Still loading"]);
  assert.deepEqual(said({}, volume), ["—", "—"]);
  assert.deepEqual(said({ closesOnly: true }, price), ["—", "Still loading"]);
  assert.deepEqual(said({}, rank), ["—", "—"]);
  const [pe] = columns(["priceEarnings"]);
  assert.deepEqual(said({ closesOnly: true, values: { marketValue: null } }, pe), ["—", "Still loading"]);
  assert.deepEqual(said({ closesOnly: true, values: { marketValue: 5e9 } }, pe), ["—", "—"], "it makes a loss");
  first.on = true;
  assert.deepEqual(said({}, rank), ["—", "Still loading"]);
  first.on = false;
});

test("whatever has to do with volume, highs and lows needs full days", () => {
  const words = /volume|52-week|day's range|low, average|dollars traded/i;
  assert.deepEqual(MEASURES.filter((m) => words.test(m.name) && !m.needs && !m.id.startsWith("line")).map((m) => m.id), []);
});
