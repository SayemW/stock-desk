import assert from "node:assert/strict";
import { test } from "node:test";
import { isFirst, isStep, likelyFirst, minutesLeft, sayFirst } from "../src/server/first-start.ts";
import { storeOwners } from "../src/server/owners.ts";
import { download } from "../src/server/bulk.ts";
import { missing } from "../src/server/measures.ts";
import { HttpError } from "../src/server/fetch.ts";
import { db } from "../src/server/db.ts";
import { caption } from "../src/web/reports.ts";

test("prices come first for the stocks on lists, then for those that most funds hold", () => {
  const names = ["AAOI", "BIG", "MID", "NONE", "OWN", "ZERO"];
  assert.deepEqual(likelyFirst(names), names, "without any counts the order stays");
  const stock = (funds: number) => ({ funds: [funds, 9000], shares: [1, 1], largest: [] });
  storeOwners({ quarters: [{ day: "2026-09-30", funds: 9999 }, { day: "2026-06-30", funds: 9999 }], stocks: { AAOI: stock(5), BIG: stock(4000), MID: stock(700) } } as never, "x");
  db.exec("INSERT INTO watchlist_members (list_id, symbol) SELECT min(id), 'OWN' FROM watchlists");
  assert.deepEqual(likelyFirst(names), ["OWN", "BIG", "MID", "AAOI", "NONE", "ZERO"]);
});

test("a download is the first one until nearly all stocks have been asked for, also after a restart", async () => {
  const names = ["A", "B", "C", "D"];
  assert.equal(isFirst(names), true);
  const bars = [{ time: "2026-12-22", open: 1, high: 1, low: 1, close: 1, volume: 1 }];
  await download(["A", "B"], async (symbol) => ({ symbol, bars, splits: [], firstTradeDate: null, fetchedAt: "" }));
  assert.equal(isFirst(names), true, "past the half, too");
  await download(["C", "D"], async (symbol) => {
    if (symbol === "D") throw new HttpError(404, "none");
    return { symbol, bars, splits: [], firstTradeDate: null, fetchedAt: "" };
  });
  assert.equal(isFirst(names), false, "a stock without prices isn't waited for");
});

test("the time left goes by the pace so far", () => {
  assert.equal(minutesLeft(10, 5900, 4000), null);
  assert.equal(minutesLeft(1000, 5900, 400_000), 33);
  assert.equal(sayFirst(1000, 5900, 400_000).textContent, "First download: 1000 of 5900, 33 min left");
  assert.equal(sayFirst(1000, 1900, 400_000, 4000).textContent, "First download: 5000 of 5900, 6 min left");
  assert.equal(sayFirst(10, 5900, 4000).textContent, "First download: 10 of 5900");
  assert.deepEqual([99, 100, 250, 499, 500, 1000].map(isStep), [false, true, true, false, true, true]);
});

test("a screen over a part of the stocks says so", () => {
  const status = { expected: 5913, loaded: 100, noData: 13, failed: 0, running: true, complete: false };
  const measured = (n: number) => ({ stocks: new Map(Array.from({ length: n }, (_, i) => [String(i), null])) }) as never;
  assert.deepEqual(missing(status, measured(100)), { expected: 5900 });
  assert.deepEqual(missing(status, measured(5880)), {});
  const report = { title: "Mine", rows: [], asOf: "2026-12-22", covered: 100 };
  assert.deepEqual(caption({ ...report, expected: 5900, complete: false } as never, true), ["Partial: 100 of 5900 stocks", "Mine: 0 found of 100 of 5900 with prices · 2026-12-22"]);
  assert.deepEqual(caption({ ...report, expected: 100, complete: true } as never, true), ["", "Mine: 0 found of 100 with prices · 2026-12-22"]);
});
