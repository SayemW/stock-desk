import assert from "node:assert/strict";
import test from "node:test";
import { newestDay } from "../scripts/daily-releases.ts";
import { nextStep, trouble } from "../scripts/daily-watch.ts";

const at = Date.parse;

test("the newest day is of what's published, not of a draft or another release", () => {
  const releases = [["data-2026-12-22", true], ["owners-2026-12-30", false], ["data-2026-12-18", false], ["data-2026-12-21", false]] as const;
  assert.equal(newestDay(releases.map(([tagName, isDraft]) => ({ tagName, isDraft }))), "2026-12-21");
  assert.equal(newestDay([]), null);
});

test("one issue is opened, changed and closed, and nothing is done where nothing has changed", () => {
  const evening = at("2026-12-22T23:30:00Z"), noon = at("2026-12-23T12:00:00Z"), run = "https://example.com/1";
  assert.equal(trouble({ day: "2026-12-21", failed: false, now: evening, run }), null);
  assert.equal(trouble({ day: "2026-12-21", failed: true, now: evening, run }), null, "a later start may put it right");
  const failed = trouble({ day: "2026-12-21", failed: true, now: noon, run })!, missing = trouble({ day: "2026-12-21", failed: false, now: noon, run })!;
  assert.match(failed, /^The data of 2026-12-22 should be out by now and isn't\. The newest is of 2026-12-21,.*\n\nThe last build failed: https/);
  assert.match(missing, /ended without an error/);
  assert.match(trouble({ day: null, failed: true, now: noon, run })!, /The newest is missing altogether/);
  assert.deepEqual(nextStep(undefined, failed, "2026-12-21"), { do: "open", body: failed });
  assert.equal(nextStep({ number: 7, body: failed }, failed, "2026-12-21"), null);
  assert.deepEqual(nextStep({ number: 7, body: failed }, missing, "2026-12-21"), { do: "edit", number: 7, body: missing });
  assert.deepEqual(nextStep({ number: 7, body: failed }, null, "2026-12-22"), { do: "close", number: 7, body: "All is well again: the data of 2026-12-22 is out." });
  assert.equal(nextStep(undefined, null, "2026-12-22"), null);
});
