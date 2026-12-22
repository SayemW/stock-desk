import assert from "node:assert/strict";
import { test } from "node:test";
import { download } from "../src/server/bulk.ts";
import { marketFile, stockFiles } from "../src/server/ready-files.ts";
import { readBars } from "../src/shared/files.ts";
import { parseKey } from "../src/shared/measures.ts";
import { financialsOf, historyOf, LENGTH_FILES, lengthName } from "../src/shared/ready.ts";
import type { Bar, History } from "../src/shared/types.ts";

const bars: Bar[] = ["2026-12-17", "2026-12-18", "2026-12-21"].map((time, i) => ({ time, open: 10 + i, high: 11.5 + i, low: 9.25 + i, close: 10.1234 + i, volume: 1000 * i }));
const stored: History = { symbol: "AAA", bars, splits: [{ date: "2026-12-18", ratio: 4 }], dividends: [{ date: "2026-12-17", amount: 0.21 }], firstTradeDate: "2026-12-17", fetchedAt: "now" };
const INFOS = ["AAA", "GONE"].map((symbol) => ({ symbol, name: `${symbol} Inc.`, exchange: "NYSE" }));

test("a stock's history comes back from its file as it was stored, and a stock without prices has no file", async () => {
  await download(["AAA"], async () => stored);
  const prior = [{ date: "2026-12-14", ranks: { AAA: 88 } }, { date: null, ranks: {} }, { date: "2026-11-20", ranks: {} }];
  const files = [...stockFiles(INFOS, { grades: null, prices: { prior } as never })];
  assert.deepEqual(files.map((f) => f.symbol), ["AAA"]);
  const file = JSON.parse(JSON.stringify(files[0])) as (typeof files)[0];
  assert.deepEqual(historyOf(file, "now"), stored);
  assert.deepEqual([file.name, file.strengthBefore], ["AAA Inc.", [{ date: "2026-12-14", rank: 88 }, { date: "2026-11-20", rank: null }]]);
  assert.match(financialsOf(file).note!, /no figures/);
});

test("the market's file has as many days of the indexes as asked for", () => {
  const file = marketFile("2026-12-21", { days: [], expected: 1, complete: true }, [{ ...stored, symbol: "^GSPC" }], 2);
  assert.deepEqual(readBars(file.indexes["^GSPC"]!), bars.slice(1));
});

test("a length has one file, however it's asked for, and one that nobody made has none", () => {
  assert.deepEqual(["changeOver", "changeOver:4:w", "changeOver:20:d"].map(lengthName), Array(3).fill("changeOver-20d"));
  assert.deepEqual(["changeOver:12:m", "changeOver:37:d", "price", "nothing"].map(lengthName), ["changeOver-12m", null, null, null]);
  for (const { name, key } of LENGTH_FILES) assert.deepEqual([lengthName(key), parseKey(key) !== null], [name, true]);
});
