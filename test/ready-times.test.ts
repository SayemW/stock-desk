import assert from "node:assert/strict";
import { test } from "node:test";
import { closedAt } from "../src/shared/calendar.ts";
import { dataTimes, homeTimes, noteReady } from "../src/server/ready-times.ts";

const MINUTE = 60_000;
const after = (day: string, minutes: number) => closedAt(day) + minutes * MINUTE;

test("before the first evening nothing is measured, and the app at home goes by the usual pace", () => {
  assert.deepEqual(dataTimes(), { ratings: null, figures: null });
  assert.deepEqual(homeTimes(), { ratings: 15, figures: 110 });
});

test("the middle one of the last five evenings counts, and each only once", () => {
  const evenings: [string, number][] = [["2026-12-14", 300], ["2026-12-15", 80], ["2026-12-16", 84], ["2026-12-17", 200], ["2026-12-18", 82], ["2026-12-21", 90]];
  for (const [day, minutes] of evenings) noteReady("ratings", day, after(day, minutes), after(day, -60));
  assert.equal(dataTimes().ratings, 84);
  noteReady("ratings", "2026-12-21", after("2026-12-21", 350), after("2026-12-21", -60));
  assert.equal(dataTimes().ratings, 84);
});

test("an app started later, an older day and a long wait show nothing of the pace", () => {
  noteReady("ratings", "2026-12-22", after("2026-12-22", 200), after("2026-12-22", 180));
  noteReady("ratings", "2026-12-22", after("2026-12-23", 80), after("2026-12-22", -60));
  noteReady("ratings", "2026-12-22", after("2026-12-22", 500), after("2026-12-22", -60));
  noteReady("figures", "2026-12-22", after("2026-12-22", 700), after("2026-12-22", -60));
  noteReady("ratings", "2026-12-22", after("2026-12-22", 40), after("2026-12-22", 30));
  assert.deepEqual(dataTimes(), { ratings: 84, figures: null });
  assert.deepEqual(homeTimes(), { ratings: 84, figures: 110 });
  noteReady("figures", "2026-12-22", after("2026-12-22", 93), after("2026-12-22", -60));
  assert.equal(dataTimes().figures, 93);
});
