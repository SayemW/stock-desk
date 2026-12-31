// What the sign in the top bar goes by.
import assert from "node:assert/strict";
import { test } from "node:test";
import { arrived, arriving, coming, stopped } from "../src/server/arriving.ts";
import { HttpError } from "../src/server/fetch.ts";

test("the sign comes after two seconds, gives each step its own pace, and says why nothing comes", () => {
  coming("behind", "2026-12-15", 20, 1000, 0);
  assert.equal(arriving(1000), null, "a short run needs no sign");
  coming("behind", "2026-12-15", 500, 1000, 60_000);
  assert.deepEqual(arriving(60_000), { what: "behind", from: "2026-12-15", minutes: 1, again: null, done: 500, of: 1000 });
  coming("days", "2026-12-15", 100, 5900, 100_000);
  assert.deepEqual(arriving(140_000), { what: "days", from: "2026-12-15", minutes: 39, again: null, done: 100, of: 5900 });
  coming("days", "2026-12-15", 5900, 5900, 2_000_000);
  coming("days", "2026-12-15", 5, 5700, 2_001_000);
  assert.equal(arriving(2_001_000)!.minutes, null, "another round of the same step has no pace yet");
  coming("days", "2026-12-15", 500, 5700, 2_046_000);
  assert.equal(arriving(2_046_000)!.minutes, 8);
  stopped(new HttpError(429, "no"), "2026-12-15", 200_000);
  assert.deepEqual(arriving(), { what: "refused", from: "2026-12-15", minutes: null, again: new Date(200_000).toISOString(), done: 0, of: 0 });
  stopped(new TypeError("fetch failed"), null, 200_000);
  assert.equal(arriving()!.what, "offline");
  arrived();
  assert.equal(arriving(), null);
});
