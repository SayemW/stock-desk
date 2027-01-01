import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as breathe, setTimeout as sleep } from "node:timers/promises";
import { first, giveWay } from "../src/server/give-way.ts";

const busy = (ms: number) => { for (const end = performance.now() + ms; performance.now() < end;); };

/** Long work in turns of 25 ms, until told to stop; says how many it has done. */
function work() {
  const pause = giveWay(), state = { turns: 0, stop: false };
  const done = (async () => { while (!state.stop) { busy(25); state.turns++; await pause(); } })();
  return { state, done };
}

/** As an answer from outside: so many pieces, one after the other. */
const inPieces = async (count: number) => { for (let i = 0; i < count; i++) await sleep(1); return "whole"; };

test("an answer that somebody waits for isn't held up by long work, which goes on after it", async () => {
  const { state, done } = work();
  await breathe();
  const before = state.turns, since = performance.now();
  assert.equal(await first(() => inPieces(60)), "whole");
  const took = performance.now() - since;
  // One turn may be under way. In turns with the work it's 60 of them, a second and a half.
  assert.ok(state.turns - before <= 2, `${state.turns - before} turns`);
  assert.ok(took < 1000, `${took} ms`);
  const then = state.turns;
  await sleep(200);
  assert.ok(state.turns > then, "it goes on");
  state.stop = true;
  await done;
});

test("one that fails lets the work go on too, and the error is the asker's", async () => {
  const { state, done } = work();
  await assert.rejects(first(() => sleep(5).then(() => { throw new Error("no such stock"); })), /no such stock/);
  const then = state.turns;
  await sleep(200);
  assert.ok(state.turns > then);
  state.stop = true;
  await done;
});

test("the work stands still for three seconds at most, also where the answer waits for that very work", async () => {
  const pause = giveWay(), since = performance.now();
  const answer = first(async () => { busy(25); await pause(); return "over"; });
  assert.equal(await Promise.race([answer, sleep(8000, "never")]), "over");
  assert.ok(performance.now() - since >= 2900);
});

test("one answer after the other, without a gap, doesn't stop the work for good", async () => {
  const { state, done } = work(), since = performance.now();
  let isOver = false;
  // Each is asked for before the one before it is there.
  const stepping = (async () => { while (!isOver) { void first(() => sleep(60)); await sleep(20); } })();
  await sleep(200);
  const then = state.turns;
  while (state.turns < then + 20 && performance.now() - since < 8000) await sleep(20);
  isOver = state.stop = true;
  await Promise.all([stepping, done]);
  // More than a turn for each time it stood still, or a ranking would take half an hour.
  assert.ok(state.turns >= then + 20, `${state.turns - then} turns`);
});
