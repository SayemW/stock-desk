// Several stocks' prices in one answer of Yahoo's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { besideUrl, readBeside } from "../src/shared/beside.ts";

test("each comparison has its own prices at the first one's times, without those it didn't trade at", () => {
  const found = readBeside({ chart: { result: [{ timestamp: [10, 20], comparisons: [
    { symbol: "AAA", chartPreviousClose: 7, open: [1, 2], high: [3, 4], low: [0.5, 1], close: [2, 3.00004] },
    { symbol: "BRK-B", open: [null, 2], high: [null, 4], low: [null, 1], close: [null, 3] },
  ] }] } });
  assert.deepEqual(found.get("AAA"), { before: 7, entries: [{ at: 10, open: 1, high: 3, low: 0.5, close: 2, volume: 0 }, { at: 20, open: 2, high: 4, low: 1, close: 3, volume: 0 }] });
  assert.deepEqual([found.get("BRK-B")!.entries.map((e) => e.at), found.get("BRK-B")!.before], [[20], null]);
  assert.equal(readBeside({ chart: {} }).size, 0);
  assert.ok(besideUrl(["AAA", "BRK-B"], "range=1mo").endsWith("/SPY?range=1mo&comparisons=AAA,BRK-B"));
});
