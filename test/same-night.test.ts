import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { compareNights, report } from "../scripts/same-night.ts";
import { daySql } from "../src/server/past-sql.ts";
import { zip } from "../src/server/ready-set.ts";
import { shortBars, shortTable } from "../src/shared/files.ts";

const bar = (time: string, close: number) => ({ time, open: close, high: close, low: close, close, volume: 1000 });
const table = (symbols: string[], price: (number | null)[], updated: string, named = true) =>
  shortTable({ asOf: "2026-12-23", updated, symbols: named ? symbols : [], names: named ? symbols : [], columns: { price, combined: price, exchange: symbols.map(() => "NYSE") } });

interface Made { updated: string; symbols: string[]; price: (number | null)[]; bars: ReturnType<typeof bar>[]; dividends: { date: string; amount: number }[]; past: number }
const made: Made = {
  updated: "2026-12-23T22:30:00Z", symbols: ["AAA", "BBB"], price: [10, 20], bars: [bar("2026-12-21", 9), bar("2026-12-22", 9.5), bar("2026-12-23", 10)],
  dividends: [{ date: "2026-09-01", amount: 0.1 }], past: 9.5,
};

/** A small night in a folder of its own, as `night.ts` leaves one. */
function night(folder: string, { updated, symbols, price, bars, dividends, past }: Made) {
  const files = { first: table(symbols, price, updated), table: table(symbols, price, updated, false), "stock/AAA": { symbol: "AAA", updated, bars: shortBars(bars), dividends } };
  for (const [path, content] of Object.entries(files)) {
    const at = join(folder, "files", path);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, zip(path, content).body);
  }
  writeFileSync(join(folder, "past.sql"), daySql("2026-12-22", zip("past", { table: table(symbols, [past, 20], updated) }).body));
}

function said(t: { after(done: () => void): void }, other: Partial<Made>) {
  const folder = mkdtempSync(join(tmpdir(), "nights-"));
  t.after(() => rmSync(folder, { recursive: true }));
  night(join(folder, "a"), made);
  night(join(folder, "b"), { ...made, ...other });
  return report(compareNights(join(folder, "a"), join(folder, "b")));
}

test("two nights with the same numbers are the same, whenever they were made", (t) => {
  const lines = said(t, { updated: "2026-12-23T23:59:00Z" });
  assert.deepEqual(lines, ["0 not the same, in 0 kinds; 0 differ by rounding"]);
});

test("each kind of number that isn't the same is named with its stocks, and no price is said", (t) => {
  const [head, ...lines] = said(t, { price: [10, null], bars: [bar("2026-12-22", 9.5), bar("2026-12-23", 12.34567)], past: 9.5004 });
  assert.match(head!, /; 2 differ by rounding$/);
  const line = (kind: string) => lines.find((l) => l.startsWith(`${kind}:`));
  assert.match(line("first columns price")!, /: 1 only in the first; 1 of: BBB$/);
  // The day that is missing at the start doesn't move the others.
  assert.match(line("stock bars close")!, /: 1 differ, 1 only in the first, at most 19%; 1 of: AAA$/);
  assert.equal(line("past table columns price"), undefined, "so little is rounding");
  assert.ok(!lines.join().includes("12.3"));
});

test("ratings are held against each other in points, those furthest apart first, and prices never are", (t) => {
  // The made-up table has the same numbers as prices and as ratings.
  const lines = (price: (number | null)[]) => said(t, { price }).filter((l) => l.startsWith("first columns "));
  assert.deepEqual(lines([11, 23]), [
    "first columns price: 2 differ, at most 13%; 2 of: BBB AAA",
    "first columns combined: 2 differ, at most 13% or 3 points; 2 of: BBB(3) AAA",
  ]);
  assert.match(lines([11, null])[1]!, /, at most 9\.1% or 1 points; 2 of: BBB AAA$/);
});

test("a stock that only one night has moves no other, and a second dividend of one day is seen", (t) => {
  const lines = said(t, { symbols: ["AA", "AAA", "BBB"], price: [5, 10, 20], dividends: [...made.dividends, { date: "2026-09-01", amount: 0.2 }] });
  assert.match(lines.find((l) => l.startsWith("first columns price:"))!, /: 1 only in the second; 1 of: AA$/);
  assert.match(lines.find((l) => l.startsWith("table columns price:"))!, /: 1 only in the second; 1 of: AA$/);
  assert.match(lines.find((l) => l.startsWith("stock dividends amount:"))!, /: 1 only in the second; 1 of: AAA$/);
});

test("a damaged file is named, and nothing of its text is", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "nights-"));
  t.after(() => rmSync(folder, { recursive: true }));
  for (const name of ["a", "b"]) night(join(folder, name), made);
  for (const body of [gzipSync('{"price": 12.34,, }'), Buffer.from("12.34")]) {
    writeFileSync(join(folder, "b", "files", "stock/AAA"), body);
    assert.throws(() => compareNights(join(folder, "a"), join(folder, "b")), { message: "stock/AAA can't be read" });
  }
});
