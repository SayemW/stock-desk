import assert from "node:assert/strict";
import test from "node:test";
import { dueDay, missingDay } from "../src/shared/due.ts";

const at = Date.parse;

test("a day's data is due 12 hours after the close: the next morning, also after weekends, holidays and half days", () => {
  assert.equal(dueDay(at("2026-12-22T08:59:00Z")), "2026-12-18", "Monday's isn't due yet");
  assert.equal(dueDay(at("2026-12-22T09:00:00Z")), "2026-12-21");
  assert.equal(dueDay(at("2026-12-22T23:00:00Z")), "2026-12-21", "nor is the same evening's");
  // The 24th closes at 13:00, the 25th is a holiday, then comes the weekend.
  assert.equal(dueDay(at("2026-12-25T05:59:00Z")), "2026-12-23");
  for (const now of ["2026-12-25T06:00:00Z", "2026-12-27T12:00:00Z", "2026-12-29T08:00:00Z"]) assert.equal(dueDay(at(now)), "2026-12-24");
  // An hour earlier by UTC in summer.
  assert.equal(dueDay(at("2026-07-08T08:00:00Z")), "2026-07-07");
  assert.equal(dueDay(at("2026-07-08T07:59:00Z")), "2026-07-06");
});

test("missing is what should be out and isn't", () => {
  const now = at("2026-12-23T12:00:00Z");
  assert.deepEqual(["2026-12-23", "2026-12-22", "2026-12-21", null].map((day) => missingDay(day, now)), [null, null, "2026-12-22", "2026-12-22"]);
});
