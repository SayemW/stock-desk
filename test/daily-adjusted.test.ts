// The daily build's reading of adjusted earnings: whom it reads first, what it takes over, and that it never stops the build.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "daily-adjusted-"));
const { db } = await import("../src/server/db.ts");
const { READER } = await import("../src/server/adjusted.ts");
const { readNewReleases } = await import("../scripts/daily-adjusted.ts");

const NOTHING = { end: null, now: null, then: null };
const kept = JSON.stringify({ asOf: "2026-12-01", splits: [], said: {}, rows: [], none: "none", growth: { quarters: NOTHING, year: NOTHING, filings: [], how: "" }, older: [], years: [] });
const store = (into: DatabaseSync, symbol: string, latest: string) => void into.prepare("INSERT OR REPLACE INTO adjusted VALUES (?, ?, ?, ?, 1)").run(symbol, READER, latest, kept);
const latest = (symbol: string) => db.prepare("SELECT latest FROM adjusted WHERE symbol = ?").get(symbol)?.latest;

/** One day's build, with SEC's newest filings as given; a company without one there fails. */
async function build(symbols: string[], filed: Record<string, string>, more: { from?: string; minutes?: number } = {}) {
  const asked: string[] = [], said: string[] = [];
  await readNewReleases(symbols, { ...more, say: (line) => said.push(line), read: async (symbol) => {
    asked.push(symbol);
    if (!filed[symbol]) throw new Error("you@example.com was refused");
    store(db, symbol, filed[symbol]);
    return "no release";
  } });
  return { asked, said: said.join("\n") };
}

test("the long run's readings are taken over, and never put over newer ones", async () => {
  const from = join(process.env.DATA_DIR!, "other.sqlite"), other = new DatabaseSync(from);
  other.exec(String(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'adjusted'").get()!.sql));
  for (const symbol of ["A", "B"]) store(other, symbol, "old");
  other.close();
  store(db, "B", "newer");
  const { said } = await build([], {}, { from });
  assert.match(said, /from the long run: 1 companies/);
  assert.deepEqual([latest("A"), latest("B")], ["old", "newer"]);
  assert.match((await build([], {}, { from })).said, /from the long run: 0 companies/, "a second time there is nothing to take, and the store can be opened again");
});

test("known companies come first, those never read after them, and those that failed last", async () => {
  const first = await build(["NEW", "BAD", "B", "A"], { A: "today", B: "newer", NEW: "today" });
  assert.deepEqual(first.asked, ["B", "A", "NEW", "BAD"]);
  assert.match(first.said, /ended as all read: 2 with something new, 1 failed/);
  assert.match(first.said, /failed: 1; still to be read: 0/);
  assert.doesNotMatch(first.said, /@/, "an error's own words don't get into the log");
  assert.deepEqual((await build(["BAD", "NEWER", "A"], { A: "today", NEWER: "x", BAD: "x" })).asked, ["A", "NEWER", "BAD"]);
});

test("of those to be read banks, funds and lenders come first, and those that failed still last", async () => {
  for (const [symbol, sic] of [["Q-FUND", "6282"], ["Q-SHOP", "5411"], ["Q-BAD", "6022"]]) db.prepare("INSERT INTO companies (symbol, outcome, data, checked_at) VALUES (?, 'ok', ?, 1)").run(symbol!, JSON.stringify({ sic }));
  await build(["Q-BAD"], {});
  assert.deepEqual((await build(["Q-BAD", "Q-SHOP", "Q-FUND"], { "Q-SHOP": "x", "Q-FUND": "x", "Q-BAD": "x" })).asked, ["Q-FUND", "Q-SHOP", "Q-BAD"]);
});

test("it stops when its time is up, and an error of its own doesn't stop the build", async () => {
  const late = await build(["A", "LATER"], { A: "today" }, { minutes: 0 });
  assert.deepEqual(late.asked, []);
  assert.match(late.said, /time is up.*\n.*still to be read: 1/);
  const broken = await build(["A"], { A: "today" }, { from: process.env.DATA_DIR! });
  assert.match(broken.said, /The build goes on/);
});
