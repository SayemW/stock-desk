// The adjusted earnings on their way through the published release: out of the build's store and into the app's.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const { adjustedOf, allAdjusted, READER } = await import("../src/server/adjusted.ts");
const { adjustedToPublish, takeAdjusted } = await import("../src/server/adjusted-release.ts");
const { db } = await import("../src/server/db.ts");
beforeEach(() => { db.exec("DELETE FROM adjusted; DELETE FROM prices"); });

const FILING = "https://www.sec.gov/Archives/edgar/data/1/000000000126000001/ex99-1.htm", NONE = { now: null, before: null };
const row = (quarter: string, now: number | null, before: number | null = null) => ({ symbol: "ONE", quarter, filed: "2026-11-01", adjusted: { now, before }, official: { now: 1, before: 1 }, filing: FILING, how: "Adjusted EPS, call Jane" });
const said = (how: string) => ({ end: "2026-09-30", pair: { now: 1.5, before: 1.25 }, official: { now: 1, before: 1 }, filing: FILING, how, filed: "2026-11-01", checked: true });
const nothing = { end: null, now: null, then: null };
function store(symbol: string, more: object = {}, reader = READER) {
  const kept = {
    asOf: "2026-12-20", splits: ["2025-01-02"], said: { x: said("Adjusted EPS") }, none: "", rows: [row("2026-09-30", 1.5, 1.25), row("2026-06-30", null), row("2026-03-31", 1.1)],
    older: [row("2025-12-31", 1, 0.9)], years: [row("2025-12-31", 4, 3.5)], growth: { quarters: { end: "2026-09-30", now: 5, then: 3 }, year: nothing, filings: [FILING], how: "words" }, ...more,
  };
  db.prepare("INSERT INTO adjusted VALUES (?, ?, 'x', ?, 1)").run(symbol, reader, JSON.stringify(kept));
}
const sent = (symbols: string[]) => JSON.parse(JSON.stringify(adjustedToPublish(symbols))) as Record<string, unknown>;
/** As it's shown, without the words. */
const wordless = (symbol: string) => JSON.parse(JSON.stringify(adjustedOf(symbol)), (key, value: unknown) => (key === "how" ? "" : value)) as unknown;

test("what the app shows is the same after the release, and no words of a company's go into it", () => {
  store("ONE");
  store("NOTHING", { rows: [{ ...row("2026-09-30", null), adjusted: NONE }], older: [], years: [] });
  store("GONE");
  const before = wordless("ONE"), release = sent(["ONE", "NOTHING"]);
  assert.deepEqual(Object.keys(release), ["ONE"]);
  assert.doesNotMatch(JSON.stringify(release), /Jane|words|how|EPS/);
  takeAdjusted(release);
  assert.deepEqual(adjustedOf("ONE"), before);
  assert.deepEqual([...allAdjusted().keys()], ["ONE"], "the release's take the place of all that were here");
});

test("nothing gets into the file but figures, days and addresses at SEC, whatever else is kept", () => {
  const more = { note: "call Jane", until: "2026-12-30", none: "why not", rows: [{ ...row("2026-09-30", 1.5, 1.25), text: "Record results", more: ["words"] }] };
  store("ONE", more);
  const names = new Set<string>(), others: unknown[] = [], day = /^\d{4}-\d\d-\d\d$/;
  JSON.stringify(adjustedToPublish(["ONE"]).ONE, function (this: unknown, key, value: unknown) {
    if (key && !Array.isArray(this)) names.add(key);
    if (typeof value === "string" ? !day.test(value) && value !== FILING : value !== null && !["object", "number"].includes(typeof value)) others.push(value);
    return value;
  });
  assert.deepEqual([...names], ["asOf", "splits", "quarters", "older", "years", "growth"]);
  assert.deepEqual(others, []);
});

test("an address that isn't one at SEC keeps its row out of the file", () => {
  store("ONE", { rows: [row("2026-09-30", 1.5), { ...row("2026-06-30", 1), filing: "https://example.com/jane" }] });
  assert.equal((sent(["ONE"]).ONE as { quarters: unknown[] }).quarters.length, 1);
});

test("readings of the reader before go along where they are still good, and not where they are in doubt", () => {
  store("ONE", {}, READER - 1);
  store("DOUBT", { said: { x: said("In the text: Adjusted EPS") } }, 2);
  assert.deepEqual(Object.keys(sent(["ONE", "DOUBT"])), ["ONE"]);
  takeAdjusted(sent(["ONE", "DOUBT"]));
  assert.equal(adjustedOf("ONE")!.quarters[0]!.now, 1.5);
});

test("a split that became known after the build is counted once, and one the build knew not again", () => {
  store("ONE");
  takeAdjusted(sent(["ONE"]));
  assert.equal(adjustedOf("ONE", [{ date: "2026-12-22", ratio: 2 }])!.quarters[0]!.now, 0.75, "by the prices it is shown with, before those of all stocks are there");
  db.prepare("INSERT INTO prices (symbol, outcome, fetched_at, splits) VALUES ('ONE', 'ok', 1, ?)").run(JSON.stringify([{ date: "2025-01-02", ratio: 4 }, { date: "2026-12-22", ratio: 2 }]));
  assert.deepEqual([adjustedOf("ONE")!.quarters[0]!.now, adjustedOf("ONE")!.growth!.then], [0.75, 1.5]);
  // One that the build found itself, and that Yahoo lists under a day some days off.
  db.prepare("UPDATE prices SET splits = ?").run(JSON.stringify([{ date: "2026-12-21", ratio: 2 }]));
  db.exec("DELETE FROM adjusted");
  store("ONE", { splits: ["2026-12-18"] });
  assert.equal(adjustedOf("ONE")!.quarters[0]!.now, 1.5);
});

test("a release without any, or with something else there, leaves alone what is here", () => {
  store("ONE");
  const before = adjustedOf("ONE"), [good] = Object.values(sent(["ONE"])) as [Record<string, unknown>];
  const bad = [{ ...good, asOf: "today" }, { ...good, quarters: [["2026-09-30", "2026-11-01", "1.5", null, FILING]] }, { ...good, years: [["2026-09-30", "2026-11-01", 1, null, "https://example.com/"]] }, { ...good, growth: [1] }, { ...good, splits: undefined }, null];
  for (const input of [undefined, null, {}, "x", ...bad.map((one) => ({ ONE: one }))]) {
    takeAdjusted(input);
    assert.deepEqual(adjustedOf("ONE"), before, JSON.stringify(input));
  }
  takeAdjusted({ BAD: bad[0], TWO: good });
  assert.deepEqual([...allAdjusted().keys()], ["TWO"], "a broken one doesn't cost the others theirs");
});

test("figures from before a split that was counted twice are neither published nor shown", () => {
  const filed = (quarter: string, day: string, now: number, before: number) => ({ ...row(quarter, now, before), filed: day });
  db.prepare("INSERT INTO prices (symbol, outcome, bars, splits, fetched_at) VALUES ('ONE', 'ok', '[]', ?, 1)").run(JSON.stringify([{ date: "2026-01-02", ratio: 2 }]));
  store("ONE", { splits: ["2026-01-02"], rows: [filed("2026-09-30", "2026-10-20", 1.1, 1)], older: [filed("2025-09-30", "2025-10-20", 0.5, 0.45)], years: [] });
  const { quarters, older, growth } = sent(["ONE"]).ONE as { quarters: unknown[]; older: unknown[]; growth: unknown };
  assert.deepEqual([quarters.length, older.length, growth], [1, 0, null]);
  assert.deepEqual([adjustedOf("ONE")!.older.length, adjustedOf("ONE")!.growth, allAdjusted().get("ONE")!.older.length], [0, null, 0]);
});

test("a growth over three years goes only with four quarters that add up to it", () => {
  const four = (last: number | null) => ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31"].map((q, i) => row(q, i === 3 ? last : 1));
  const growthOf = (rows: unknown[]) => {
    db.exec("DELETE FROM adjusted");
    store("ONE", { rows, older: [], years: [], growth: { quarters: { end: "2026-09-30", now: 4, then: 2 }, year: nothing, filings: [], how: "" } });
    return [(sent(["ONE"]).ONE as { growth: unknown }).growth, adjustedOf("ONE")!.growth?.now ?? null];
  };
  assert.deepEqual(growthOf(four(1.3)), [["2026-09-30", 4, 2], 4]);
  assert.deepEqual(growthOf(four(2)), [null, null]);
  // Without all four there is nothing to hold it against.
  assert.deepEqual(growthOf(four(null)), [["2026-09-30", 4, 2], 4]);
  assert.deepEqual(growthOf(four(2).slice(0, 3)), [["2026-09-30", 4, 2], 4]);
});
