import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { gzipSync } from "node:zlib";
import { changes, FILES, roundIn } from "../scripts/rounds.ts";
import { shortTable, type Table } from "../src/shared/files.ts";

const SYMBOLS = ["AAA", "BBB", "CCC", "DDD"];
interface Made { day?: string; price?: number[]; days?: string[]; rs?: (number | null)[]; combined?: (number | null)[]; highs?: string[]; body?: (text: string) => string | Buffer; without?: string }

/** A round's files: every measure of the Strong trend list is met by all but where its RS Rating is too low. */
function round(t: TestContext, { day = "2026-12-24", price = [123.45, 123.45, 123.45, 123.45], days, rs = [90, 85, 81, 79], combined = [99, 97, 90, null], highs = ["AAA"], body = (text) => text, without }: Made = {}) {
  const folder = mkdtempSync(join(tmpdir(), "rounds-")), all = (value: string | number | boolean) => SYMBOLS.map(() => value);
  t.after(() => rmSync(folder, { recursive: true }));
  const table = (symbols: string[], columns: Table["columns"]) => shortTable({ asOf: day, updated: `${day}T21:20:00Z`, symbols, names: symbols, columns });
  const more: Table["columns"] = { longAverages: all(true), aboveLow: all(50), lineOffHigh: all(-1), upDownVolume: all(1.2), average200Rising: all(6), "vsAverage:150:d": all(5) };
  if (without) delete more[without];
  const first = { priceDay: days ?? all(day), price, avgVolume: all(1e6), "vsAverage:50:d": all(5), offHigh: all(-2), strength12: rs, strength6: rs, strength3: rs, combined, earnings: [90, 90, 90, 90] };
  mkdirSync(join(folder, "period"));
  for (const [name, content] of Object.entries({ first: table(SYMBOLS, first), table: table([], more), reports: { "new-highs": highs }, "period/vsAverage-200d": table([], { "vsAverage:200:d": all(5) }) })) writeFileSync(join(folder, name), body(JSON.stringify(content)));
  return folder;
}
const line = (lines: string[], name: string) => lines.find((l) => l.startsWith(`${name}: `));

test("two rounds are held against each other in counts, zipped or not", (t) => {
  const before = roundIn(round(t)), after = roundIn(round(t, { rs: [90, 79, 84, 80], combined: [99, null, 96, 50], highs: ["BBB", "CCC"], body: gzipSync }));
  const lines = changes(before, after);
  assert.equal(lines[0], "Two rounds of 2026-12-24");
  assert.equal(line(lines, "RS Rating"), "RS Rating: 4 rated in both, 3 by 1 or more, 2 by 2 or more, 2 by 3 or more, 1 by 6 or more, 0 by 11 or more, at most 6; 0 newly rated, 0 no longer");
  assert.match(line(lines, "Composite Rating")!, /^Composite Rating: 2 rated in both, .*; 1 newly rated, 1 no longer$/);
  assert.equal(line(lines, "Strong trend"), "Strong trend: 3 before, 3 now; 1 came, 1 went");
  assert.equal(line(lines, "top-rated"), "top-rated: 2 before, 2 now; 1 came, 1 went");
  assert.equal(line(lines, "new-highs"), "new-highs: 1 before, 2 now; 2 came, 1 went");
});

test("closes that differ are counted by how far, for stocks that have the day in both", (t) => {
  const before = roundIn(round(t, { price: [100, 50, 7.775, 20], days: ["2026-12-24", "2026-12-24", "2026-12-24", "2026-12-23"] })), after = roundIn(round(t, { price: [100, 50.004, 8.17, 20] }));
  assert.equal(line(changes(before, after), "Closes"), "Closes: 3 in both, 2 differ, 1 by more than half a cent, 1 by over 0.1%, 1 by over 1%, 0 by over 5%, at most 4.83%; 1 have the day only now, 0 no longer");
});

test("no price is said, and no symbol where nothing is far off", (t) => {
  const said = changes(roundIn(round(t)), roundIn(round(t, { rs: [85, 80, 80, 74], highs: [] }))).join("\n");
  assert.doesNotMatch(said, /AAA|BBB|CCC|DDD|123/);
});

test("the stocks with the day in one round alone are named, and those whose rating moved far, without the rating", (t) => {
  const on = (...days: string[]) => days.map((d) => `2026-12-${d}`);
  const lines = changes(roundIn(round(t, { days: on("24", "24", "23", "24") })), roundIn(round(t, { days: on("23", "24", "24", "24"), rs: [90, 79, 84, 60] })));
  assert.deepEqual(lines.slice(2, 4), ["With the day only now: CCC", "With the day only before: AAA"]);
  assert.equal(lines[lines.findIndex((l) => l.startsWith("RS Rating")) + 1], "Moved by 6 or more: BBB, DDD");
  assert.doesNotMatch(lines.join("\n"), /\b(79|60|123)\b/);
});

test("rounds of two days aren't compared, and a list that a file can't answer says so", (t) => {
  const whole = roundIn(round(t));
  assert.deepEqual(changes(whole, roundIn(round(t, { day: "2026-12-28" }))), ["Nothing to compare: the earlier round is of 2026-12-24, this one of 2026-12-28"]);
  assert.equal(line(changes(whole, roundIn(round(t, { without: "upDownVolume" }))), "Strong trend"), "Strong trend: can't be told, as a round lacks it");
});

test("the files to fetch are named, with those of the lengths that the rules ask for", () => {
  assert.deepEqual(FILES.slice(0, 3), ["first", "table", "reports"]);
  assert.ok(FILES.includes("period/vsAverage-200d"));
});

test("a damaged file is named, and nothing of its text is", (t) => {
  assert.throws(() => roundIn(round(t, { body: () => '{"price": 123.45,, }' })), { message: "first can't be read" });
});
