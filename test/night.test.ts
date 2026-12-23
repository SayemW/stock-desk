// What the night's scripts refuse before they begin. What they make is tested in ready-set, ready-past and past-online.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { mustBeNew } from "../scripts/ready.ts";
import { readCount } from "../scripts/ready-past.ts";

test("a night only goes into a new folder or an empty one", () => {
  const folder = mkdtempSync(join(tmpdir(), "night-"));
  mustBeNew(folder);
  mustBeNew(join(folder, "none"));
  writeFileSync(join(folder, "mine"), "");
  assert.throws(() => mustBeNew(folder), /isn't empty/);
});

test("how many past days is a number typed in full", () => {
  assert.deepEqual(["1", "10", "250"].map(readCount), [1, 10, 250]);
  for (const text of ["", "0", "-1", "1.5", "ten", "1e9", "10 days", "Infinity"]) assert.throws(() => readCount(text), /how many days/, text);
});
