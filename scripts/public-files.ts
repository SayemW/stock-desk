// The files of a day that anybody may have: the companies, the ratings with the groups, and what they add up to.
// Whoever has downloaded a day and ranked it writes them: the daily build, and an evening that makes the website's night too.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Downloaded } from "./daily-facts.ts";
import { jsonFile, tableFile } from "./daily-files.ts";
import { adjustedToPublish } from "../src/server/adjusted-release.ts";
import { db } from "../src/server/db.ts";
import { allFound } from "../src/server/found-splits.ts";
import { standings } from "../src/server/groups.ts";
import { MANIFEST_FORMAT, type Manifest } from "../src/shared/manifest.ts";
import { toPublish } from "../src/shared/published-groups.ts";

/**
 * Writes them to `out`, which is emptied first. `day` has passed `checkDay`, and its ratings and groups are those last
 * worked out here. Prices only where the caller says so.
 */
export async function writePublic(day: Downloaded, out: string, withPrices = false): Promise<Manifest> {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const ratings = { day: day.session, ...day.rankings, groups: toPublish(standings()), found: allFound(), adjusted: adjustedToPublish(day.symbols) };
  const files = await Promise.all([
    tableFile(db, "companies", day.symbols, out),
    jsonFile("ratings", ratings, out).then((file) => ({ kind: "ratings" as const, ...file })),
    ...(withPrices ? [tableFile(db, "prices", day.symbols, out)] : []),
  ]);
  const { prices, companies } = day.facts;
  const manifest: Manifest = {
    format: MANIFEST_FORMAT, day: day.session, built: new Date().toISOString(),
    counts: { symbols: day.symbols.length, prices: prices.ok, companies: companies.ok }, failed: day.failed, files,
  };
  // Last, so that a folder with a manifest is a whole day.
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  return manifest;
}
