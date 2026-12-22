import assert from "node:assert/strict";
import { test } from "node:test";
import { COMBINED_WEIGHTS, ratingAmong, STRENGTH, type Components } from "../src/shared/formulas.ts";
import { lettered, likeness, tradingOf, weightsFor } from "../scripts/reference/buying.ts";
import { industryCheck } from "../scripts/reference/industry.ts";
import { parseCsv, readReference } from "../scripts/reference/file.ts";
import { overallOf, strengthUnder } from "../scripts/reference/others.ts";
import { fitWeights, overallWith } from "../scripts/reference/overall-weights.ts";
import { furthest, isFitted, pairs, stepOf } from "../scripts/reference/text.ts";
import { volumePressure } from "../src/shared/pressure.ts";

test("a CSV may have quotes, semicolons, empty cells and a mark at its start", () => {
  assert.deepEqual(parseCsv('\uFEFFSymbol,Name,RS\r\nA,"One, ""two""",5\r\nB,,\r\n\r\n'), [["Symbol", "Name", "RS"], ["A", 'One, "two"', "5"], ["B", "", ""]]);
  assert.deepEqual(parseCsv("a;b\n1;2,5"), [["a", "b"], ["1", "2,5"]]);
});

test("columns are known by their names or by what one is told, and odd values are counted", () => {
  const { reference, notes, unused } = readReference("Ticker,RS 12M,EPS Rating,Mine,Business,Price\nbrk-b,88,-,b+,A,5\nX,120,40,F,b-,6\n", "a.csv", { Mine: "buying" });
  assert.deepEqual([...reference.months12], [["BRK.B", 88]]);
  assert.deepEqual([...reference.earnings], [["X", 40]]);
  assert.deepEqual([...reference.buying], [["BRK.B", "B+"]]);
  assert.deepEqual([...reference.business], [["BRK.B", "A"], ["X", "B"]]);
  assert.ok(notes.includes('months12: column "RS 12M", 1 stocks, 1 values not understood'));
  assert.ok(notes.includes("overall: no column"));
  assert.deepEqual(unused, ["Price"]);
  assert.throws(() => readReference("Ticker,A\nX,1", "a.csv", { B: "earnings" }), /columns are Ticker, A/);
  assert.throws(() => readReference("Name\nX", "a.csv"), /No column for the symbol/);
});

test("JSON may be a list, or go by symbol inside something else", () => {
  for (const data of [[{ symbol: "A", overall: 7 }], { ratings: { A: { overall: 7 }, B: { overall: null } } }])
    assert.deepEqual([...readReference(JSON.stringify(data), "x.json").reference.overall], [["A", 7]]);
});

const symbols = Array.from({ length: 400 }, (_, i) => `S${i}`);

test("the two halves are about as large, and a perfect order gets nearly every letter right", () => {
  const fitted = symbols.filter(isFitted).length;
  assert.ok(fitted > 150 && fitted < 250);
  const list = symbols.map((symbol, i) => ({ symbol, score: i ** 2, theirs: Math.floor((13 * i) / 400) }));
  assert.ok(likeness(list) > 0.99);
  assert.ok(likeness(list.map((x) => ({ ...x, score: -x.score }))) < -0.99);
  const found = lettered(list);
  assert.equal(found.length, 400 - fitted);
  assert.ok(found.every((p) => Math.abs(p.ours - p.theirs) <= 1));
});

test("the weights are found again that a target was made with", () => {
  const features = symbols.map((_, i) => [Math.sin(i), Math.cos(3 * i), (i % 7) - 3]);
  const [a, b, c] = weightsFor(features, features.map(([x, y, z]) => 2 * x! - y! + 0.5 * z!));
  assert.ok(Math.abs(a! - 2) < 0.01 && Math.abs(b! + 1) < 0.01 && Math.abs(c! - 0.5) < 0.01);
});

test("today's measure of buying is the app's own", () => {
  const bars = Array.from({ length: 140 }, (_, i) => ({ time: String(i), open: 10, high: 12 + Math.sin(i), low: 8 - Math.cos(i), close: 10 + Math.sin(i * i), volume: 100 + (i % 9) }));
  assert.ok(Math.abs(tradingOf(bars)!.score - volumePressure(bars)!.score) < 1e-12);
});

test("a missing letter stands where it is told to", () => {
  const parts = { strength: 50, earnings: 50, buying: "C", quality: "C", industry: { rank: 50, of: 100 }, offHigh: 0 };
  const rows = new Map<string, Components>([["A", parts], ["B", { ...parts, quality: null, strength: 51 }], ["C", { ...parts, strength: 40 }]]);
  assert.ok(overallOf(rows).get("B")! > overallOf(rows).get("A")!);
  assert.ok(overallOf(rows, 0).get("B")! < overallOf(rows, 0).get("A")!);
});

test("a young stock's lacking periods count as the rule says", () => {
  const all = (change: number) => ({ months3: STRENGTH.months3.map(() => change), months6: [], months12: [] });
  const old = Array.from({ length: 100 }, (_, i) => ({ symbol: `O${i}`, days: 500, ranked: true, changes: all(1 + i / 100) }));
  const stocks = [...old, { symbol: "NEW", days: 0, ranked: false, changes: all(3) }];
  const rated = (rule: Parameters<typeof strengthUnder>[0]) => strengthUnder(rule, stocks, "months3").get("NEW");
  assert.equal(rated("as now"), 99);
  assert.equal(rated("middle for a period it lacks"), ratingAmong(50, 100));
  assert.equal(rated("partly, by the days it has"), ratingAmong(50, 100));
});

test("a group whose stocks agree there is off by its index, a mixed one by its members", () => {
  const theirs = new Map([["A", "E"], ["B", "E"], ["C", "D-"], ["D", "A+"], ["F", "C"], ["G", "E"]]);
  const { rows } = industryCheck([{ name: "One", letter: "A", members: ["A", "B", "C"] }, { name: "Two", letter: "C", members: ["D", "F", "G"] }], theirs);
  assert.deepEqual(new Map(rows.map((r) => [r.name, r.cause])), new Map([["One", "index"], ["Two", "members"]]));
  assert.equal(industryCheck([{ name: "One", letter: "A", members: ["A", "B"] }], theirs).rows[0]!.cause, "too few");
});

test("the furthest are named with both ratings, and those that agree aren't", () => {
  const list = pairs(new Map([["A", 5], ["B", 9], ["C", null]]), new Map([["A", 5], ["B", 2], ["C", 1]]));
  assert.equal(furthest(list), "Furthest off, ours/theirs:\n  B 9/2");
  assert.equal(stepOf("A+") - stepOf("E"), 12);
});

test("our weights give the app's overall rating, and others are found from the ratings made with them", () => {
  const letter = (i: number, all: readonly string[]) => all[(i * 7919) % all.length]!;
  const rows = new Map(symbols.map((symbol, i): [string, Components] => [symbol, {
    strength: 1 + ((i * 37) % 99), earnings: 1 + ((i * 61) % 99), buying: i % 11 ? letter(i, ["A+", "A", "B-", "C", "D+", "E"]) : null,
    quality: i % 13 ? letter(i, [..."ABCDE"]) : null, industry: i % 17 ? { rank: 1 + ((i * 53) % 130), of: 130 } : null, offHigh: -((i * 29) % 70) / 100,
  }]));
  assert.deepEqual(overallWith(rows, COMBINED_WEIGHTS), overallOf(rows));
  const fitted = fitWeights(rows, overallWith(rows, { ...COMBINED_WEIGHTS, buying: 0.94 }), isFitted);
  assert.ok(Math.abs(fitted.buying - 0.94) < 0.1, `${fitted.buying}`);
});
