import assert from "node:assert/strict";
import { test } from "node:test";
import { readManifest, type Manifest } from "../src/shared/manifest.ts";

const hash = "a".repeat(64);
const file = { kind: "ratings", name: "ratings.json.gz", size: 1, sha256: hash, rawSize: 2, rawSha256: hash } as const;
const manifest: Manifest = {
  format: 1, day: "2026-12-22", built: "2026-12-22T22:40:00.000Z", counts: { symbols: 3, prices: 2, companies: 2 }, failed: [], files: [file],
};

test("only a whole manifest of this format is taken", () => {
  assert.deepEqual(readManifest(JSON.parse(JSON.stringify(manifest))), manifest);
  const wrong: unknown[] = [
    null, "x", { ...manifest, format: 2 }, { ...manifest, day: "today" }, { ...manifest, built: undefined }, { ...manifest, files: [] }, { ...manifest, counts: {} },
    { ...manifest, files: [null] }, { ...manifest, files: [file, file] },
    ...["../x.gz", "a/b", ""].map((name) => ({ ...manifest, files: [{ ...file, name }] })),
    { ...manifest, files: [{ ...file, sha256: "abc" }] }, { ...manifest, files: [{ ...file, size: 0 }] }, { ...manifest, files: [{ ...file, kind: "lists" }] },
  ];
  for (const m of wrong) assert.equal(readManifest(m), null, JSON.stringify(m));
});
