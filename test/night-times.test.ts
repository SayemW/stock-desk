// When the next evening's data can be expected, by when the last nights went online.
import assert from "node:assert/strict";
import { test } from "node:test";
import { timesOf, type Sent } from "../scripts/night-times.ts";
import { dataTimes, setTimes } from "../src/server/ready-times.ts";
import { closedAt } from "../src/shared/calendar.ts";

const sent = (name: string, minutes: number): Sent => ({ name, at: closedAt(name.slice(0, 10)) + minutes * 60_000 });
const LONG = [sent("2026-12-16-f1-0100", 230), sent("2026-12-17-f1-0100", 250), sent("2026-12-18-f1-0100", 270)];
const SHORT = ["2026-12-21", "2026-12-22", "2026-12-23"].flatMap((day, i) => [sent(`${day}-f1-2250-early`, 100 + i), sent(`${day}-f1-0010`, 190 + i)]);

test("until three evenings of a way are measured, the time is the one worked out beforehand", () => {
  assert.deepEqual(timesOf([], true), { ratings: 110, figures: 195 });
  assert.deepEqual(timesOf([], false), { ratings: 240, figures: 240 });
  assert.deepEqual(timesOf([...LONG, ...SHORT.slice(0, 4)], true), { ratings: 110, figures: 195 });
});

test("only evenings that went the way of the next one count, and of them the last five", () => {
  assert.deepEqual(timesOf([...LONG, ...SHORT], true), { ratings: 101, figures: 191 });
  assert.deepEqual(timesOf([...LONG, ...SHORT], false), { ratings: 250, figures: 250 });
  const old = ["2026-12-10", "2026-12-11", "2026-12-14"].map((day) => sent(`${day}-f1-0100`, 100)), more = ["2026-12-15", "2026-12-21"].map((day) => sent(`${day}-f1-0100`, 260));
  assert.equal(timesOf([...old, ...LONG, ...more], false).ratings, 260);
});

test("a short day counts from its own close, and a night made once more or made up for later doesn't count", () => {
  const short = { name: "2026-12-24-f1-1950-early", at: Date.parse("2026-12-24T19:55:00Z") };
  assert.equal(timesOf([...SHORT.slice(2), short], true).ratings, 102);
  const again = [...LONG, sent("2026-12-18-f1-0900-again", 350), sent("2026-12-15-f1-1300", 900), { name: "test", at: 1 }];
  assert.equal(timesOf(again.toReversed(), false).ratings, 250);
});

test("they are what the night's market file says", () => {
  setTimes("2026-12-23", { ratings: 101, figures: 191 });
  assert.deepEqual(dataTimes(), { ratings: 101, figures: 191 });
  setTimes("2026-12-24", { ratings: 110, figures: 195 });
  assert.deepEqual(dataTimes(), { ratings: 110, figures: 195 });
});
