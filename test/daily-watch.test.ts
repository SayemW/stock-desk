import assert from "node:assert/strict";
import test from "node:test";
import { newestDay } from "../scripts/daily-releases.ts";
import { behind, nextStep, trouble } from "../scripts/daily-watch.ts";

const at = Date.parse;

test("the newest day is of what's published, not of a draft or another release", () => {
  const releases = [["data-2026-12-22", true], ["owners-2026-12-30", false], ["data-2026-12-18", false], ["data-2026-12-21", false]] as const;
  assert.equal(newestDay(releases.map(([tagName, isDraft]) => ({ tagName, isDraft }))), "2026-12-21");
  assert.equal(newestDay([]), null);
});

test("one issue is opened, changed and closed, and nothing is done where nothing has changed", () => {
  const evening = at("2026-12-22T23:30:00Z"), noon = at("2026-12-23T12:00:00Z"), run = "https://example.com/1";
  assert.equal(trouble("2026-12-21", evening, run), null, "a later start may still bring it");
  const first = trouble("2026-12-21", noon, run)!, later = trouble("2026-12-21", at("2026-12-24T12:00:00Z"), run)!;
  assert.equal(first, "The data of 2026-12-22 is missing: https://example.com/1");
  assert.equal(later, "The data of 2026-12-23 is missing: https://example.com/1");
  assert.equal(trouble(null, noon, run), first);
  assert.deepEqual(nextStep(undefined, first, "2026-12-21"), { do: "open", body: first });
  assert.equal(nextStep({ number: 7, body: first }, first, "2026-12-21"), null);
  assert.deepEqual(nextStep({ number: 7, body: first }, later, "2026-12-21"), { do: "edit", number: 7, body: later });
  assert.deepEqual(nextStep({ number: 7, body: first }, null, "2026-12-22"), { do: "close", number: 7, body: "All is well again: the data of 2026-12-22 is out." });
  assert.equal(nextStep(undefined, null, "2026-12-22"), null);
});

test("the release that all days go into has to have the newest one, once it's there", () => {
  assert.equal(behind("2026-12-24", null, "run"), null);
  assert.equal(behind("2026-12-24", "2026-12-24", "run"), null);
  assert.equal(behind("2026-12-24", "2026-12-23", "run"), 'The release "data" has 2026-12-23 and not 2026-12-24: run');
  assert.match(behind("2026-12-24", "", "run")!, /has no whole day/);
});
