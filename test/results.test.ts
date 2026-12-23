import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { justOut, latestResults, moveSince, withAwaited } from "../src/shared/results.ts";
import type { Bar, Period, ShownPeriod, SymbolInfo } from "../src/shared/types.ts";
import { justReported } from "../src/shared/stocks.ts";

const quarter = (end: string, announced: string | null, eps: number | null = 1): Period => ({
  start: "", end, eps, sales: eps, epsChange: eps && 50, salesChange: eps && 20, epsDerived: false, salesDerived: false, announced,
});

test("an announcement counts before its quarter's figures are in", () => {
  const list = [quarter("2026-06-30", "2026-07-28")];
  assert.deepEqual(latestResults(list, "2026-07-28"), { day: "2026-07-28", filed: true });
  assert.deepEqual(latestResults(list, "2026-10-27"), { day: "2026-10-27", filed: false });
  // About the same quarter again: still the first announcement.
  assert.deepEqual(latestResults(list, "2026-08-20"), { day: "2026-07-28", filed: true });
  assert.deepEqual(latestResults([quarter("2026-06-30", null)], "2026-05-02"), null);
  // The quarterly report is known to be filed, but its figures are missing.
  assert.deepEqual(latestResults([quarter("2026-09-30", null, null)], "2026-10-27"), { day: "2026-10-27", filed: false });
  assert.deepEqual(latestResults([], "2026-10-27"), { day: "2026-10-27", filed: false });
  assert.equal(latestResults([], null), null);
});

test("a quarter that's reported but has no figures yet stands with its end, where that's sure", () => {
  const ends = (list: readonly ShownPeriod[]) => list.map((q) => `${q.end} ${q.announced} ${q.awaited ?? ""}`.trim());
  const newest = (list: Period[], day: string | null) => ends(withAwaited(list, day, "2026-12-22")).at(-1);
  const year = [quarter("2025-11-28", "2025-12-10"), quarter("2026-08-28", "2026-09-11")];
  assert.equal(newest(year, "2026-12-09"), "2026-11-27 2026-12-09 true");
  assert.equal(withAwaited(year, "2026-12-09", "2026-12-22").length, 3);
  assert.equal(newest(year, null), "2026-08-28 2026-09-11");
  // No year before to go by: still the right month.
  for (const [end, day, month] of [["2026-12-31", "2027-05-10", "2027-03"], ["2027-01-31", "2027-05-20", "2027-04"], ["2026-11-30", "2027-03-20", "2027-02"], ["2026-06-30", "2026-10-20", "2026-09"]] as const) {
    assert.equal(withAwaited([quarter(end, null)], day, day).at(-1)!.end.slice(0, 7), month);
  }
  // The report is filed, its figures are missing: the same quarter, not one more.
  assert.deepEqual(ends(withAwaited([quarter("2026-10-31", null, null)], "2026-11-19", "2026-12-22")), ["2026-10-31 2026-11-19 true"]);
  // Two quarters on it could be either.
  assert.equal(withAwaited(year, "2027-03-20", "2027-03-22").length, 2);
  // Nothing has followed for half a year.
  assert.equal(withAwaited(year, "2026-12-09", "2027-06-30").length, 2);
  assert.deepEqual(withAwaited([], "2026-12-09", "2026-12-22"), []);
});

test("the move runs from the close before the announcement", () => {
  const time = ["2026-10-23", "2026-10-26", "2026-10-27"];
  assert.ok(Math.abs(moveSince(time, [90, 100, 110], "2026-10-26")! - (110 / 90 - 1) * 100) < 1e-9);
  assert.ok(Math.abs(moveSince(time, [90, 100, 110], "2026-10-25")! - (110 / 90 - 1) * 100) < 1e-9); // a Sunday
  assert.equal(moveSince(time, [90, 100, 110], "2026-10-28"), null);
  assert.equal(moveSince(time, [90, 100, 110], "2026-10-01"), null);
  assert.ok(justOut("2026-10-20", "2026-10-27") && !justOut("2026-10-19", "2026-10-27"));
});

test("the report lists recent results newest first and holds back an older quarter's growth", async () => {
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "desk-results-"));
  const { db } = await import("../src/server/db.ts");
  await import("../src/server/owners.ts"); // makes the tables the measures read
  const { announcedDays } = await import("../src/server/companies.ts");
  const { buildMeasures, stocksOf } = await import("../src/server/measures.ts");
  const now = Date.now();
  const day = (back: number) => new Date(now - back * 86_400_000).toISOString().slice(0, 10);
  const bars = (price: number, last = 0): Bar[] => Array.from({ length: 60 }, (_, i) => {
    const close = i === 59 ? price * 1.1 : price;
    return { time: day(59 - i + last), open: close, high: close, low: close, close, volume: 200_000 };
  });
  const add = (symbol: string, announced: string, quarters: Period[], prices = bars(50)) => {
    db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at) VALUES (?, 'ok', ?, 0)").run(symbol, JSON.stringify(prices));
    db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at) VALUES (?, 'ok', ?, ?, 0)").run(symbol, `3 0001-26-1 ${announced} []`,
      JSON.stringify({ symbol, sic: "", industry: "", quarters, years: [], annual: {}, shares: null }));
  };
  add("IN", day(3), [quarter(day(30), day(3))]);
  add("WAIT", day(1), [quarter(day(120), day(90))]);
  add("OLD", day(20), [quarter(day(40), day(20))]);
  add("CHEAP", day(1), [quarter(day(30), day(1))], bars(5));
  add("STALE", day(1), [quarter(day(30), day(1))], bars(50, 2));
  add("NONE", "", [quarter(day(30), null)]);
  assert.equal(announcedDays().get("WAIT"), day(1));
  assert.equal(announcedDays("NONE").size, 0);
  await buildMeasures(["IN", "WAIT", "OLD", "CHEAP", "STALE", "NONE"].map((symbol): SymbolInfo => ({ symbol, name: symbol, exchange: "NYSE" })), []);
  const { rows, covered } = justReported(stocksOf({ grades: null, prices: null }));
  assert.deepEqual(rows.map((r) => [r.symbol, r.epsChange, r.awaiting]), [["WAIT", null, true], ["IN", 50, undefined]]);
  assert.equal(covered, 5);
});

test("deliveries or a first estimate days after a quarter's end aren't its results, unless the company is always that quick", () => {
  const ends = ["2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30"];
  const usual = ["2025-10-22", "2026-01-28", "2026-04-22", "2026-07-22"], quick = ["2025-10-09", "2026-01-09", "2026-04-08", "2026-07-09"];
  const of = (days: (string | null)[]) => ends.map((end, i) => quarter(end, days[i]!));
  assert.deepEqual(latestResults(of(usual), "2026-10-02"), { day: "2026-07-22", filed: true });
  assert.deepEqual(latestResults(of(usual), "2026-10-21"), { day: "2026-10-21", filed: false });
  assert.deepEqual(latestResults(of(quick), "2026-10-08"), { day: "2026-10-08", filed: false });
  // One early estimate among the earlier quarters doesn't make a company quick.
  assert.equal(latestResults(of([...usual.slice(0, 3), "2026-07-02"]), "2026-10-02")!.day, "2026-07-02");
  // Nothing to go by: it's taken for results, as before.
  assert.equal(latestResults(of([null, null, null, null]), "2026-10-02")!.day, "2026-10-02");
});
