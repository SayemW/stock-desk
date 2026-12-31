// For some hours of the night Yahoo has the latest day of the S&P 500 empty.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { lateIndexes, takeIndexes } from "../scripts/daily-facts.ts";
import { keepingLastDay } from "../src/server/yahoo.ts";
import { INDEXES } from "../src/shared/market.ts";
import type { History } from "../src/shared/types.ts";

const upTo = (days: string[], partial = false): History => ({
  symbol: "X", splits: [], firstTradeDate: null, fetchedAt: "",
  bars: days.map((time, i) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1, ...(partial && i === days.length - 1 && { partial }) })),
});
const MON = "2026-12-21", TUE = "2026-12-22", WED = "2026-12-23";

test("a night ends at once where an index lacks the day, and says which", async () => {
  await takeIndexes(TUE, () => Promise.resolve(upTo([MON, TUE])));
  // Started late, it may have the next day already.
  await takeIndexes(TUE, () => Promise.resolve(upTo([MON, TUE, WED], true)));
  await assert.rejects(takeIndexes(TUE, (symbol) => Promise.resolve(upTo(symbol === INDEXES[0]!.symbol ? [MON] : [MON, TUE]))),
    { message: `Yahoo has no prices of ${TUE} for S&P 500 yet` });
  // The Dow and the Russell hold up nothing.
  await takeIndexes(TUE, (symbol) => Promise.resolve(upTo(["^DJI", "^RUT"].includes(symbol) ? [MON] : [MON, TUE])));
});

test("a day that was there isn't given up for an answer without it", () => {
  const whole = upTo([MON, TUE]), less = upTo([MON]);
  assert.equal(keepingLastDay(whole, less), whole);
  assert.equal(keepingLastDay(less, whole), whole);
  assert.equal(keepingLastDay(null, less), less);
  // The same day anew, as after a correction.
  const again = upTo([MON, TUE]);
  assert.equal(keepingLastDay(whole, again), again);
  // What was fetched during trading isn't the day's close.
  assert.equal(keepingLastDay(upTo([MON, TUE], true), less), less);
});

test("only a day that Yahoo lacks lets the build and the night end well; no answer stays an error", async () => {
  const get = (symbol: string) => Promise.resolve(upTo(symbol === "^DJI" ? [MON] : [MON, TUE]));
  assert.deepEqual((await lateIndexes(TUE, get)).map((i) => i.name), ["Dow Jones Industrial"]);
  // Only those asked for are looked at.
  assert.deepEqual(await lateIndexes(TUE, get, INDEXES.filter((i) => i.needed)), []);
  await assert.rejects(lateIndexes(TUE, () => Promise.reject(new Error("offline"))), /offline/);
});

test("without the day nothing is made, kept or sent, and a missing day is still told of", () => {
  const read = (file: string) => readFileSync(`.github/workflows/${file}.yml`, "utf8"), daily = read("daily");
  const steps = `${daily}${read("upload")}`.split("\n      - ");
  const [builds, nights, sends, keeps, publishes] = ["scripts/daily.ts out", "scripts/night.ts", "upload.ts night", "scripts/daily-keep.ts", "daily-publish.ts out"].map((what) => steps.filter((step) => step.includes(what)));
  assert.deepEqual([builds, nights, sends, keeps, publishes].map((all) => all!.length), [1, 4, 3, 1, 1]);
  for (const step of [builds, nights, sends, keeps, publishes].flat()) assert.match(step!, /if: (always\(\) && )?steps\.(yahoo|history)\.outputs\.there == 'true'( && steps\.kept\.outcome != 'success')?\n|if: steps\.still\.outputs\.due == 'true'\n/);
  // Those that go by another step hang on the day by that one.
  const goesBy = (id: string, by: string) => {
    const its = steps.filter((step) => step.includes(`\n        id: ${id}\n`));
    assert.ok(its.length && its.every((step) => step.includes(`\n        if: steps.${by}\n`)), id);
  };
  goesBy("still", "made.outcome == 'success'");
  goesBy("made", "history.outputs.there == 'true'");
  goesBy("history", "yahoo.outputs.there == 'true'");
  // The job that opens the issue runs in any case, and goes by what is published.
  assert.match(daily, /\n {2}watch:\n {4}needs: build\n {4}if: always\(\)\n/);
});
