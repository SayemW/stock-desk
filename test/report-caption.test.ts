import assert from "node:assert/strict";
import test from "node:test";
import { REPORTS } from "../src/shared/reports.ts";
import { caption } from "../src/web/reports.ts";

const report = { title: "Volume leaders", rows: [], covered: 5911, expected: 6000, complete: true, asOf: "2026-12-21" };

test("no stock with more volume than usual means that the volumes aren't known yet", () => {
  const leaders = { ...report, title: REPORTS["volume-leaders"] };
  assert.equal(caption(leaders, false)[0], "The day's volumes aren't known yet");
  assert.equal(caption({ ...leaders, title: REPORTS["new-highs"] }, false)[0], "");
});

test("the title row says only what is out of the ordinary, and all of it when pointed at", () => {
  assert.deepEqual(caption({ ...report, complete: false }, false), [
    "Partial: 5911 of 6000 stocks",
    "Volume leaders: 0 found in 5911 of 6000 stocks · 2026-12-21",
  ]);
  assert.match(caption(report, true)[1], /5911 with prices/);
  assert.equal(caption(report, false)[0], "");
  const gone = "Earnings Stability is gone: found without that rule.", both = caption({ ...report, scarce: gone }, true);
  assert.ok(both.every((text) => text.includes(gone)), "also where the line is cut short and one points at it");
  assert.equal(caption({ ...report, asOf: null }, false)[0], "No prices yet");
});
