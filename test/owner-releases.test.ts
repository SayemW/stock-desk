import assert from "node:assert/strict";
import test from "node:test";
import { missing, outdated, positionsOf } from "../scripts/owner-releases.ts";

const assets = (...names: string[]) => names.map((name) => ({ name, size: 5, digest: "sha256:aa" }));
const file = { name: "owners-2026-06-30-8-1.json.gz", size: 5, sha256: "aa", rawSize: 9, rawSha256: "bb" };

test("a file that didn't arrive, or not whole, is named", () => {
  assert.deepEqual(missing(["positions-3-2026-06-30.parquet", file.name], file, assets(file.name)), ["positions-3-2026-06-30.parquet"]);
  assert.deepEqual(missing([file.name], file, [{ name: file.name, size: 4 }]), [file.name]);
  assert.deepEqual(missing([file.name], file, [{ name: file.name, size: 5, digest: "sha256:cc" }]), [file.name]);
  assert.deepEqual(missing([file.name], file, assets(file.name)), []);
});

test("only the app's older files and quarters no longer shown go", () => {
  const days = ["2024-06-30", "2024-09-30", "2024-12-31", "2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30"];
  const there = assets("manifest.json", "owners-1.json.gz", "owners-2.json.gz", file.name, "something.else", "positions-2024-09-30.parquet", ...days.map((d) => positionsOf(d)));
  assert.deepEqual(outdated(there, [file.name, "owners-2.json.gz"]), ["owners-1.json.gz", "positions-2024-09-30.parquet", "positions-3-2024-06-30.parquet"]);
});
