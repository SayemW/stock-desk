// Adjusted earnings older than the newest report: whether the company gave none, or it wasn't read.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { behind, behindLines, behindSummary, newestQuarters } from "../scripts/adjusted-behind.ts";
import type { ReleaseRow } from "../src/server/releases.ts";
import type { AdjustedEps } from "../src/shared/types.ts";

const NEWEST = "2026-09-30", BEFORE = "2026-06-30";
const row = (symbol: string, quarter: string, how: string, now: number | null = null): ReleaseRow =>
  ({ symbol, quarter, adjusted: { now, before: null }, official: { now: null, before: null }, filing: null, how });
const shownTo = (end: string): AdjustedEps => ({ quarters: [{ end, filed: end, now: 1, before: 1, filing: "", how: "" }], older: [], years: [], growth: null });

test("each company that is behind counts once, by why", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE companies (symbol TEXT, data TEXT)");
  const put = db.prepare("INSERT INTO companies VALUES (?, ?)");
  for (const symbol of ["FINE", "NEAR", "NONE", "UNREAD", "PICTURE", "ASIDE", "SILENT"]) put.run(symbol, JSON.stringify({ quarters: [{ end: BEFORE }, { end: NEWEST }] }));
  put.run("EMPTY", JSON.stringify({ quarters: [] }));
  put.run("NOTHING", null);
  const newest = newestQuarters(db);
  assert.equal(newest.size, 7);
  assert.equal(newestQuarters(db, new Set(["FINE"])).size, 1);

  const shown = new Map([...newest.keys(), "NOTHING"].map((s) => [s, shownTo(BEFORE)]));
  shown.set("FINE", shownTo(NEWEST)).set("NEAR", shownTo("2026-09-26"));
  const all = behind(newest, shown, [
    row("NONE", NEWEST, "no adjusted EPS in its tables"), row("UNREAD", "2026-09-27", "not sure: several adjusted figures, or so"),
    row("PICTURE", NEWEST, "no EPS in its tables"), row("ASIDE", NEWEST, "Adjusted EPS", 3), row("SILENT", BEFORE, "Adjusted EPS", 1),
  ]);
  assert.deepEqual(all.map((b) => [b.symbol, b.why]), [["NONE", "none"], ["UNREAD", "unread"], ["PICTURE", "unread"], ["ASIDE", "unread"], ["SILENT", "release"]]);
  assert.equal(behindSummary(all, shown.size), [
    "Adjusted earnings older than the newest report: 5 of 8 companies with any",
    "  gave none: 1 (NONE)", "  not read: 3 (UNREAD, PICTURE, ASIDE)", "  no release found: 1 (SILENT)",
  ].join("\n"));
  assert.equal(behindLines(all)[1], "UNREAD,2026-09-30,adjusted,not read,2026-06-30,,not sure: several adjusted figures; or so");
});
