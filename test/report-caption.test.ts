import assert from "node:assert/strict";
import test from "node:test";
import { caption } from "../src/web/reports.ts";

const report = { title: "Volume leaders", rows: [], covered: 5911, expected: 6000, complete: true, asOf: "2026-12-21" };

test("compact captions retain coverage, date and download warnings", () => {
  assert.deepEqual(caption({ ...report, complete: false }, false), [
    "Partial · Volume leaders: 0 found · 2026-12-21",
    "Volume leaders: 0 found in 5911 of 6000 stocks · 2026-12-21 (download not complete)",
  ]);
  assert.match(caption(report, true)[1], /5911 with prices/);
  assert.equal(caption({ ...report, asOf: null }, false)[0], "No prices yet");
});
