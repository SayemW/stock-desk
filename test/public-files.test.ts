// What anybody may have of a day: these files, and no price unless it's asked for.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import type { Downloaded } from "../scripts/daily-facts.ts";

const { db } = await import("../src/server/db.ts");
await import("../src/server/bulk.ts");
await import("../src/server/companies.ts");
const { writePublic } = await import("../scripts/public-files.ts");

const PRICE = 123.4567, LAST = "2026-12-22";
const day = {
  session: LAST, symbols: ["AAA"], index: [], failed: [], facts: { prices: { ok: 1 }, companies: { ok: 1 } },
  rankings: { prices: { date: LAST, ratings: {} }, grades: { ranks: {} } },
} as unknown as Downloaded;

test("the companies and the ratings are written, without the prices, and the manifest names them", async () => {
  db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at) VALUES ('AAA', 'ok', ?, 1)").run(JSON.stringify([{ time: LAST, close: PRICE }]));
  db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at) VALUES ('AAA', 'ok', 'x', '{}', 1), ('GONE', 'ok', 'x', '{}', 1)").run();
  const out = mkdtempSync(join(tmpdir(), "public-"));
  writeFileSync(join(out, "old"), "from the day before");
  const manifest = await writePublic(day, out);
  assert.deepEqual(readdirSync(out).sort(), ["companies.sqlite.gz", "manifest.json", "ratings.json.gz"]);
  assert.deepEqual(manifest.files.map((f) => f.kind), ["companies", "ratings"]);
  assert.deepEqual(JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")), manifest);
  const ratings = JSON.parse(gunzipSync(readFileSync(join(out, "ratings.json.gz"))).toString());
  assert.deepEqual(Object.keys(ratings), ["day", "prices", "grades", "groups", "found", "adjusted"]);
  const companies = gunzipSync(readFileSync(join(out, "companies.sqlite.gz"))).toString("latin1");
  assert.ok(companies.includes("AAA") && !companies.includes("GONE") && !companies.includes(String(PRICE)));
  await writePublic(day, out, true);
  assert.ok(existsSync(join(out, "prices.sqlite.gz")), "only where it's asked for");
});
