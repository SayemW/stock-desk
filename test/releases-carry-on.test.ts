import assert from "node:assert/strict";
import { test } from "node:test";
import { carryOn, counts, stopAt, toRead, type Outcome } from "../scripts/releases-carry-on.ts";

const at = (text: string) => Date.parse(`${text}:00Z`);
const quiet = { say: () => undefined };

test("a run stops after five hours, and before the daily build of a weekday", () => {
  // A Tuesday night, after the daily build.
  assert.equal(stopAt(at("2026-12-22T23:50")), at("2026-12-23T04:50"));
  assert.equal(stopAt(at("2026-12-23T20:00")), at("2026-12-23T22:05"));
  // Waiting behind the build that is under way, it counts from when it begins.
  assert.equal(stopAt(at("2026-12-22T22:06")), at("2026-12-23T03:06"));
  // No build on a Saturday.
  assert.equal(stopAt(at("2026-12-26T20:00")), at("2026-12-27T01:00"));
});

/** Runs of a made-up reader that share one store, as the runs on GitHub do. */
function trial(symbols: string[], broken: ReadonlySet<string>) {
  const outcomes = new Map<string, Outcome>(), asked: string[] = [];
  let clock = 0;
  const run = (until: number) => carryOn({
    symbols: toRead(symbols, outcomes), until, now: () => clock, ...quiet,
    async read(symbol) {
      asked.push(symbol);
      clock++;
      await Promise.resolve();
      if (broken.has(symbol)) throw new Error("no answer");
      outcomes.set(symbol, "read");
      return "read";
    },
    failed: (symbol) => { outcomes.set(symbol, "failed"); },
  });
  return { outcomes, asked, run };
}

test("a run that was stopped goes on with what is missing, and asks nobody twice but those that failed", async () => {
  const symbols = Array.from({ length: 40 }, (_, i) => `S${i}`), broken = new Set(["S3"]);
  const { outcomes, asked, run } = trial(symbols, broken);
  assert.equal(await run(10), "time is up");
  const first = asked.length;
  assert.ok(first >= 10 && first < 20);
  assert.equal(counts(symbols, outcomes), `40 companies; read: ${first - 1}; no adjusted EPS: 0; no release: 0; not sure: 0; failed: 1; still to be read: ${40 - first}`);
  broken.clear();
  assert.equal(await run(1000), "all read");
  assert.equal(asked.length, 41);
  // The one that failed comes last, and is put right.
  assert.equal(asked.at(-1), "S3");
  assert.ok(symbols.every((s) => outcomes.get(s) === "read"));
});

test("when nothing works any more a run ends early, and the rest stay to be read", async () => {
  const symbols = Array.from({ length: 200 }, (_, i) => `S${i}`);
  const { outcomes, asked, run } = trial(symbols, new Set(symbols));
  assert.equal(await run(1000), "too many failures");
  assert.ok(asked.length < 35);
  assert.equal(toRead(symbols, outcomes).length, 200);
});
