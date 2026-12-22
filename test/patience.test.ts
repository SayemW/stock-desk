import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { onWaiting, patiently } from "../src/web/patience.ts";

const busy = (seconds: number, status = 503) => new Response("{}", { status, headers: { "retry-after": String(seconds) } });
let now = Date.parse("2026-12-22T15:00:00Z");
/** Lets time pass a tenth of a second at a time. */
function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: now += 10 * 60_000 });
  return async (seconds: number) => {
    for (let i = 0; i < seconds * 10; i++) {
      t.mock.timers.tick(100);
      await new Promise(setImmediate);
    }
  };
}

test("a busy server is asked again after the time it names, and the page says that it waits", async (t) => {
  const pass = clock(t), said: boolean[] = [];
  onWaiting((waiting) => said.push(waiting));
  let asked = 0, status = 0;
  void patiently(async () => (++asked === 1 ? busy(5) : new Response("{}"))).then((r) => { status = r.status; });
  await pass(4.5);
  assert.deepEqual([asked, said], [1, [true]]);
  await pass(1);
  assert.deepEqual([asked, status, said], [2, 200, [true, false]]);
});

test("while the page waits, its other questions aren't sent either", async (t) => {
  const pass = clock(t), said: boolean[] = [];
  onWaiting((waiting) => said.push(waiting));
  let first = 0, others = 0;
  const all = [patiently(async () => (++first === 1 ? busy(5, 429) : new Response("{}")))];
  await pass(1);
  for (let i = 0; i < 3; i++) all.push(patiently(async () => { others++; return new Response("{}"); }));
  await pass(3);
  assert.deepEqual([first, others], [1, 0]);
  await pass(2);
  await Promise.all(all);
  // Said once, however many wait.
  assert.deepEqual([first, others, said], [2, 3, [true, false]]);
});

test("it gives up after a minute with the server's words, and the pauses grow", async (t) => {
  const pass = clock(t);
  let asked = 0, status = 0;
  void patiently(async () => { asked++; return busy(1); }).then((r) => { status = r.status; });
  await pass(61);
  assert.deepEqual([asked, status], [6, 503]);
  await pass(20);
  // Far more than a minute isn't waited for at all, and other errors are answers.
  assert.equal((await patiently(async () => busy(600))).status, 503);
  assert.equal((await patiently(async () => new Response("{}", { status: 503 }))).status, 503);
  assert.equal((await patiently(async () => new Response("{}", { status: 404 }))).status, 404);
});
