import assert from "node:assert/strict";
import test from "node:test";
import { ratingsMessage } from "../src/web/ratings.ts";

const idle = { expected: 100, loaded: 80, noData: 6, failed: 2, running: false, complete: false };

test("pending stocks include failures and unvisited stocks but exclude confirmed no-data", () => {
  assert.match(ratingsMessage(idle), /14 of 100 stocks pending/);
});

test("distinguishes a running download from unavailable ranks after completion", () => {
  const ready = { ...idle, loaded: 94, failed: 0 };
  assert.match(ratingsMessage({ ...ready, running: true }), /full price download/);
  assert.match(ratingsMessage({ ...ready, complete: true }), /rankings are unavailable/);
});
