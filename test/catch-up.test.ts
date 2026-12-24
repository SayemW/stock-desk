// What stored prices lack, and what is asked for so that they are whole again. Without storage or network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closedAt } from "../src/shared/calendar.ts";
import { currentSession, firstDifference, keepWhole, lackOf, lastSessions, mayHavePaid, onTurn, planOf, withKnownCloses, withShortDay, type Lack } from "../src/shared/catch-up.ts";
import type { Bar } from "../src/shared/types.ts";
import { NOT_KNOWN } from "../src/shared/volume.ts";

const DUE = "2026-12-23", DAYS = lastSessions(DUE, 60), SESSIONS = lastSessions(DUE);
const bar = (time: string, i: number): Bar => ({ time, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1000 });
const BARS = DAYS.map(bar), without = (...days: string[]) => BARS.filter((b) => !days.includes(b.time));
const upTo = (day: string) => BARS.filter((b) => b.time <= day);

test("what a stock lacks is read from its days", () => {
  assert.equal(lackOf(BARS, SESSIONS), null);
  assert.deepEqual(lackOf(upTo("2026-12-22"), SESSIONS), { behind: 1, gaps: [] });
  assert.deepEqual(lackOf(upTo("2026-12-16"), SESSIONS), { behind: 5, gaps: [] });
  assert.deepEqual(lackOf(without("2026-12-18"), SESSIONS), { behind: 0, gaps: ["2026-12-18"] });
  assert.deepEqual(lackOf(upTo("2026-10-01"), SESSIONS), { behind: Infinity, gaps: [] });
  assert.deepEqual(lackOf([], SESSIONS), { behind: Infinity, gaps: [] });
});

test("half a day, or one without its volume, isn't whole, and a flat day without trades is", () => {
  const change = (at: number, part: Partial<Bar>) => BARS.with(at, { ...BARS.at(at)!, ...part });
  assert.deepEqual(lackOf(change(-1, { partial: true }), SESSIONS), { behind: 1, gaps: [] });
  assert.deepEqual(lackOf(change(-2, { volume: 0 }), SESSIONS), { behind: 0, gaps: ["2026-12-22"] });
  assert.deepEqual(lackOf(change(-1, { volume: 0 }), SESSIONS), { behind: 0, gaps: [DUE] });
  assert.equal(lackOf(change(-2, { volume: 0, high: 100, low: 100 }), SESSIONS), null);
  assert.equal(lackOf(BARS.slice(-3), SESSIONS), null, "before its first day nothing is missing");
  assert.equal(lackOf([...BARS, { ...bar("2026-12-24", 60), partial: true }], SESSIONS), null, "a day under way doesn't count");
});

const plan = (lacks: Record<string, Lack>, short = true, others = 0) => {
  const names = [...Object.keys(lacks), ...Array.from({ length: others }, (_, i) => `Z${i}`)];
  return planOf(names, new Map(Object.entries(lacks)), short);
};

test("one session missing comes 20 at a time, more by the month, and what lies further back whole", () => {
  const lacks = { A: { behind: 1, gaps: [] }, B: { behind: 5, gaps: [] }, C: { behind: 0, gaps: ["2026-12-18"] }, D: { behind: Infinity, gaps: [] }, E: { behind: 1, gaps: ["2026-12-18"] } };
  assert.deepEqual(plan(lacks), { latest: ["A"], month: ["B", "C", "E"], all: ["D"], waiting: [] });
  assert.deepEqual(plan(lacks, false).month, ["A", "B", "C", "E"], "once a newer session has begun, the short form is about that one");
});

test("a day that most stocks lack isn't asked for with each of them", () => {
  const lost = { behind: 0, gaps: ["2026-12-22"] }, lacks = { A: lost, B: lost, C: { behind: 1, gaps: ["2026-12-22"] }, D: { behind: 0, gaps: ["2026-12-18", "2026-12-22"] } };
  assert.deepEqual(plan(lacks), { latest: ["C"], month: ["D"], all: [], waiting: ["A", "B"] });
  assert.deepEqual(plan({ A: lost, B: lost }, true, 5).month, ["A", "B"], "one that few lack is their own");
});

test("the short form's day goes on only after the session before, at the close it names", () => {
  const stored = upTo("2026-12-22"), last = stored.at(-1)!.close, short = { price: 170, at: 0, previousClose: last, high: 171.004, low: 168, volume: 5000 };
  const bars = withShortDay(stored, DUE, DUE, short)!;
  assert.deepEqual(bars.at(-1), { time: DUE, open: 0, high: 171.004, low: 168, close: 170, volume: NOT_KNOWN });
  assert.equal(lackOf(bars, SESSIONS), null, "a missing open is left to the round, and the volume comes later");
  assert.deepEqual(withShortDay([...stored, { ...bar(DUE, 9), partial: true }], DUE, DUE, short), bars, "in place of the half day");
  assert.equal(withShortDay(stored, DUE, DUE, { ...short, previousClose: last / 2 }), null, "a split");
  assert.equal(withShortDay(stored, DUE, "2026-12-24", short), null, "another day");
  assert.equal(withShortDay(upTo("2026-12-21"), DUE, DUE, short), null, "a day between is missing");
  assert.equal(withShortDay(stored, DUE, DUE, { ...short, volume: 0 }), null, "no volume, though the price moved");
});

test("an old close that changed shows, and a day that comes with less doesn't replace a whole one", () => {
  const closes = new Map(BARS.slice(-20).map((b) => [b.time, b.close + 0.004]));
  assert.equal(firstDifference(BARS, closes), null, "rounding is no difference");
  closes.set("2026-12-10", 50);
  assert.equal(firstDifference(BARS, closes), "2026-12-10");
  const empty = BARS.map((b) => ({ ...b, volume: 0 }));
  assert.deepEqual(keepWhole(empty, BARS), BARS);
  assert.deepEqual(keepWhole(empty.map((b) => ({ ...b, close: b.close / 2 })), BARS)[0]!.volume, 0, "on other shares it isn't the same day any more");
});

test("each stock has its turn within 20 sessions, once", () => {
  const names = Array.from({ length: 100 }, (_, i) => `S${i}`), whole = new Map<string, string>(), had: string[] = [];
  for (const day of lastSessions(DUE, 20)) {
    const turn = onTurn(names, whole, day);
    for (const symbol of turn) whole.set(symbol, day);
    had.push(...turn);
    assert.deepEqual(onTurn(names, whole, day), [], "a second look on the same day takes no more");
  }
  assert.equal(new Set(had).size, 100);
  assert.equal(had.length, 100);
});

test("the session under way is today's from the opening on", () => {
  const close = closedAt(DUE), hour = 3_600_000;
  assert.equal(currentSession(close - 7 * hour), "2026-12-22");
  assert.equal(currentSession(close - 6 * hour), DUE);
  assert.equal(currentSession(close + 5 * hour), DUE);
});

test("a day of which only the close is known goes in its place, and says that the rest isn't", () => {
  const stored = without("2026-12-22"), bars = withKnownCloses(stored, SESSIONS, new Map([["2026-12-22", 160], [DUE, 1]]))!;
  assert.deepEqual(bars.at(-2), { time: "2026-12-22", open: 0, high: NaN, low: NaN, close: 160, volume: 0 });
  assert.equal(bars.length, BARS.length);
  assert.equal(withKnownCloses(BARS, SESSIONS, new Map([["2026-12-22", 160]])), null);
  assert.equal(withKnownCloses(stored, SESSIONS, new Map()), null, "a close that isn't known can't be put in");
  assert.deepEqual(withKnownCloses(stored, SESSIONS, new Map(), ["2026-12-22"])!.at(-2), { time: "2026-12-22", open: 0, high: NaN, low: NaN, close: NaN, volume: 0 }, "but the place of a day still to come is kept");
  assert.equal(withKnownCloses(BARS, SESSIONS, new Map(), ["2026-12-22"]), null);
});

test("a payer is asked for from three days before its next dividend by its rhythm, until that is there", () => {
  const quarterly = ["2025-12-22", "2026-03-23", "2026-06-22", "2026-09-21"].map((date) => ({ date }));
  assert.equal(mayHavePaid(quarterly, "2026-12-16", "2026-12-17"), false);
  assert.equal(mayHavePaid(quarterly, "2026-12-17", "2026-12-18"), true);
  assert.equal(mayHavePaid([...quarterly, { date: "2026-12-18" }], "2026-12-18", "2026-12-21"), false);
  assert.equal(mayHavePaid(quarterly, "2027-01-11", "2027-01-12"), false, "one that stopped paying isn't waited for");
  assert.equal(mayHavePaid(quarterly, "2026-12-21", "2026-12-21"), false, "known up to today");
  assert.equal(mayHavePaid([{ date: "2026-09-21" }], "2026-12-17", "2026-12-18"), false, "one payment has no rhythm");
  const uneven = ["2025-03-20", "2025-08-14", "2026-03-19"].map((date) => ({ date }));
  assert.equal(mayHavePaid(uneven, "2026-08-12", "2026-08-13"), true, "one in March and one in August");
  assert.equal(mayHavePaid(uneven, "2026-06-01", "2026-06-02"), false);
});
