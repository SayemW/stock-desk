import assert from "node:assert/strict";
import { test } from "node:test";
import { PACE, untilNext } from "../src/web/live.ts";

const at = (time: string) => untilNext(Date.parse(`2026-12-23T${time}Z`));

test("outside trading it asks once a minute, and again right after the opening", () => {
  assert.equal(at("14:10:00"), PACE.quiet);
  // A minute from here would be 46 seconds into the trading day, which opens at 14:30.
  assert.equal(at("14:29:46"), 14_500);
  assert.equal(at("14:29:59.900"), 600);
  assert.equal(at("14:30:00.500"), PACE.quiet);
});
