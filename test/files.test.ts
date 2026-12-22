import assert from "node:assert/strict";
import { test } from "node:test";
import { readBars, readTable, shortBars, shortTable, type Table } from "../src/shared/files.ts";
import type { Bar } from "../src/shared/types.ts";

/** As a file would hold it. */
const written = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T;

test("bars come back from the short form as they were", () => {
  const bars: Bar[] = [
    { time: "2026-03-06", open: 10.1, high: 10.3, low: 9.99, close: 10.2, volume: 1200 },
    // Over a weekend with the change to summer time, then a day missed.
    { time: "2026-03-09", open: 0.1234, high: 0.3, low: 0.0001, close: 0.2999, volume: 0 },
    { time: "2026-03-11", open: 731_250.5, high: 740_000, low: 731_250.5, close: 739_999.9999, volume: 5_123_456_789, partial: true },
  ];
  assert.deepEqual(readBars(written(shortBars(bars))), bars);
  assert.deepEqual(readBars(written(shortBars(bars.slice(0, 1)))), bars.slice(0, 1));
  assert.deepEqual(readBars(written(shortBars([]))), []);
});

test("a table comes back with numbers as the page shows them, and all else as it was", () => {
  const table: Table = {
    asOf: "2026-12-21", updated: "2026-12-21T22:30:00.000Z", symbols: ["A", "B", "C"], names: ["Aa", "Bb", "Cc"],
    columns: {
      price: [123.4567, null, 0.0421], change: [1.23456, -0.004, null], "changeOver:3:w": [12.345678, 1234.567, null], marketValue: [3_412_345_678_901, null, 12_345.6],
      combined: [99, null, 1], shortAverages: [true, false, null], exchange: ["NYSE", "Nasdaq", "NYSE"], reported: [null, "2026-12-18", null], funds: [null, null, null],
    },
  };
  assert.deepEqual(readTable(written(shortTable(table))), {
    ...table,
    columns: { ...table.columns, change: [1.23, -0.004, null], "changeOver:3:w": [12.35, 1234.57, null], marketValue: [3_412_300_000_000, null, 12_346] },
  });
});

test("a number just short of a round one isn't written as that", () => {
  const values = [19.997, -0.4996, 20, 7.123456, 0.004, null];
  const table = { asOf: "2026-12-21", updated: "", symbols: [], names: [], columns: { offHigh: values, marketValue: [49_999_960_000, 51_234_567_890] } };
  assert.deepEqual(readTable(shortTable(table)).columns, { offHigh: [19.997, -0.4996, 20, 7.12, 0.004, null], marketValue: [49_999_960_000, 51_235_000_000] });
});
