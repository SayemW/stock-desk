// A day that Yahoo has lost, given from another computer: what goes out, what is refused, and where it goes in.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { storedIn } from "../scripts/give-day.ts";
import { givenSql, lacking, readGiven, takeOut, withGiven, type GivenPiece, type Stored } from "../scripts/given-days.ts";
import type { RawBar, RawStock } from "../src/shared/kept.ts";
import type { Bar } from "../src/shared/types.ts";

const DAY = "2026-12-22", bar = (time: string, close: number, volume = 1000): Bar => ({ time, open: close, high: close + 1, low: close - 1, close, volume });
const days = (close = 10, volume = 1000) => [bar("2026-12-21", close), bar(DAY, close + 0.5, volume), bar("2026-12-23", close + 1)];
const stored = (symbol: string, bars = days(), more: Partial<Stored> = {}): Stored => ({ symbol, bars, isOurs: false, isLate: true, ...more });
const kept = (bars: RawBar[], splits: RawStock["splits"] = []): RawStock => ({ bars, splits, dividends: [], firstTrade: null, whole: "2026-12-23" });

test("only whole days as Yahoo gave them go out, and the rest is counted by its reason", () => {
  const { given, left } = takeOut(DAY, [
    stored("AAA"), stored("O'DD"), stored("OURS", days(), { isOurs: true }), stored("EARLY", days(), { isLate: false }), stored("PART", days().with(1, { ...bar(DAY, 10), partial: true })),
    stored("HOURS", days(10, 0)), stored("NONE", days().toSpliced(1, 1)), stored("NEW", days().slice(1)), stored("ODD", days().with(1, { ...bar(DAY, 10), low: 0 })), stored("OUT", days().with(1, { ...bar(DAY, 10), open: 20 })),
  ]);
  assert.deepEqual(given, { day: DAY, stocks: { AAA: [10.5, 11.5, 9.5, 10.5, 1000, 10] } });
  assert.deepEqual(Object.fromEntries(left), { "with a name that the history can't have": 1, "put right by us": 1, "from before the day was over": 2, "without a volume": 1, "without that day, or the one before": 2, "with a price that can't be": 2 });
  assert.throws(() => takeOut("2026-12-25", []), /Nothing was traded/);
});

test("it goes through the table as it is, in place of what there was, and a lost part is noticed", () => {
  const db = new DatabaseSync(":memory:"), read = () => readGiven(db.prepare("SELECT * FROM given_days").all() as unknown as GivenPiece[]);
  db.exec(readFileSync("migrations-history/0002_given.sql", "utf8"));
  // Not alike, so that they fill more than one part.
  const many = Object.fromEntries(Array.from({ length: 6000 }, (_, i) => [`S${i}`, [Math.sin(i) + 2, 9, 1, Math.cos(i) + 3, i * 7919, Math.sin(i * 3) + 4]])) as Record<string, [number, number, number, number, number, number]>;
  assert.throws(() => givenSql({ day: DAY, stocks: { AAA: [1, 1, 1, 1, 1, 1] } }, "2026-12-24T10:00"), /Only 1 stocks/);
  db.exec(givenSql({ day: DAY, stocks: { AAA: [1, 1, 1, 1, 1, 1] } }, "2026-12-24T10:00", 1));
  db.exec(givenSql({ day: DAY, stocks: many }, "2026-12-24T10:05"));
  assert.deepEqual(read(), [{ day: DAY, stocks: many }]);
  assert.throws(() => givenSql({ day: "2026' --", stocks: many }, "2026-12-24T10:00"));
  db.exec("DELETE FROM given_days WHERE part = 1");
  assert.throws(read, /isn't whole/);
  db.exec("UPDATE given_days SET parts = 1, text = 'secret' WHERE part = 0; DELETE FROM given_days WHERE part > 0");
  assert.throws(read, (error: Error) => /can't be read/.test(error.message) && !error.message.includes("secret"));
});

test("it goes in only where the history lacks the day and both are on the same shares", () => {
  const without = days().toSpliced(1, 1), one = [10.5, 11.5, 9.5, 10.5, 1000, 10] as [number, number, number, number, number, number];
  const stocks = new Map(Object.entries({
    MISSING: kept(without), HOURS: kept(days().with(1, { ...bar(DAY, 10.45), volume: 0 })), THERE: kept(days(10, 1200)), OTHER: kept(without.map((b) => ({ ...b, close: b.close * 1.01 }))),
    FAR: kept(days().with(1, { ...bar(DAY, 12), volume: 0 })),
    SPLIT: kept(without.map((b) => bar(b.time, b.close / 2)), [{ date: "2026-12-23", ratio: 2 }]), LATE: kept(without, [{ date: "2026-12-23", ratio: 2 }]), TWICE: kept(without.map((b) => bar(b.time, b.close / 3)), [{ date: "2026-12-23", ratio: 2 }, { date: "2026-12-30", ratio: 3 }]), LAST: kept(without.slice(0, 1)), UNGIVEN: kept(without),
  }));
  const found = lacking(stocks, [{ day: DAY, stocks: Object.fromEntries([...stocks.keys()].filter((s) => s !== "UNGIVEN").map((s) => [s, one])) }]);
  assert.deepEqual([...found.keys()], ["MISSING", "HOURS", "SPLIT", "LATE", "TWICE"]);
  assert.deepEqual(found.get("SPLIT"), [{ time: DAY, open: 5.25, high: 5.75, low: 4.75, close: 5.25, volume: 2000 }]);
  assert.equal(found.get("TWICE")![0]!.close, 3.5, "it was given with the first of the two splits in it");
  assert.deepEqual(withGiven(stocks.get("HOURS")!, found.get("HOURS")!).bars, days());
  assert.equal(lacking(stocks, []).size, 0);
});

test("the app's own store is read as it is, and ours are known by the splits that we found", () => {
  const folder = mkdtempSync(join(tmpdir(), "given-")), file = join(folder, "stock-desk.sqlite"), db = new DatabaseSync(file);
  db.exec("CREATE TABLE prices (symbol TEXT PRIMARY KEY, bars TEXT, fetched_at INTEGER); CREATE TABLE found_splits (symbol TEXT)");
  const put = db.prepare("INSERT INTO prices VALUES (?, ?, ?)"), late = Date.parse("2026-12-22T22:20:00Z");
  put.run("AAA", JSON.stringify(days()), late);
  put.run("BBB", JSON.stringify(days()), late - 10 * 60_000);
  put.run("CCC", JSON.stringify(days()), late);
  put.run("DDD", null, late);
  db.exec("INSERT INTO found_splits VALUES ('CCC')");
  db.close();
  assert.deepEqual([...storedIn(file, DAY)].map(({ symbol, isOurs, isLate }) => [symbol, isOurs, isLate]), [["AAA", false, true], ["BBB", false, false], ["CCC", true, true]]);
  rmSync(folder, { recursive: true });
});
