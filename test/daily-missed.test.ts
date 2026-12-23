import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { look, type Run } from "../scripts/daily-missed.ts";

const out = (...days: string[]) => days.map((day) => ({ tagName: `data-${day}`, isDraft: false }));
const run = (createdAt: string, conclusion = "success"): Run => ({ createdAt, conclusion, status: conclusion ? "completed" : "in_progress" });
const starts = (at: string, days: string[], ...runs: Run[]) => look(out(...days), runs, Date.parse(at)).start;

test("a merge starts the build from an hour after the close, if the day is missing", () => {
  // In winter a session ends at 21:00 UTC. At 21:15 the day before is the last one to be built.
  assert.equal(starts("2026-12-23T21:15:00Z", ["2026-12-22"]), false);
  assert.equal(starts("2026-12-23T22:00:00Z", ["2026-12-22"]), true);
  // In summer it's 20:00, and on 24 December 18:00.
  assert.deepEqual(["2026-07-14T20:59:00Z", "2026-07-14T21:00:00Z"].map((at) => starts(at, ["2026-07-13"])), [false, true]);
  assert.deepEqual(["2026-12-24T18:59:00Z", "2026-12-24T19:00:00Z"].map((at) => starts(at, ["2026-12-23"])), [false, true]);
  // On Christmas Day, and while the market is open, it's still the session before.
  assert.equal(starts("2026-12-25T23:00:00Z", ["2026-12-24"]), false);
  assert.equal(starts("2026-12-23T16:00:00Z", ["2026-12-21"]), true);
});

test("it doesn't start a second build beside one, nor again after one that failed", () => {
  const night = "2026-12-24T03:00:00Z", days = ["2026-12-22"];
  assert.equal(starts(night, days, run("2026-12-23T22:17:00Z", "")), false);
  assert.equal(starts(night, days, run("2026-12-23T22:17:00Z", "failure")), false);
  assert.equal(starts(night, days, run("2026-12-23T22:17:00Z", "timed_out")), false);
  // Those from before were for another day, and one that was cancelled has tried nothing.
  assert.equal(starts(night, days, run("2026-12-23T18:00:00Z"), run("2026-12-23T17:00:00Z", "failure")), true);
  assert.equal(starts(night, days, run("2026-12-23T22:17:00Z", "cancelled")), true);
  // A draft is what a failed run leaves: the day isn't out.
  assert.equal(look([{ tagName: "data-2026-12-23", isDraft: true }], [], Date.parse(night)).start, true);
});

test("the workflow that looks has no secret, and nobody else's code gets its rights", () => {
  const text = readFileSync(".github/workflows/missed.yml", "utf8");
  assert.doesNotMatch(text, /secrets\.|environment:|pull_request|workflow_run|npm /);
  assert.match(text, /\non:\n {2}push:\n {4}branches: \[main\]\npermissions:\n {2}contents: read\n/);
});
