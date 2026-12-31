// How long nothing is asked after a refusal.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError, retryAfter } from "../src/shared/http-error.ts";
import { patient } from "../src/shared/patient.ts";

const TRADING = Date.parse("2026-12-22T17:40:00Z");

test("requests that fail together count once", async (t) => {
  t.mock.method(console, "error", () => {});
  let now = TRADING;
  const client = patient((status) => Promise.reject(new HttpError(Number(status), "failed")), () => now);
  await Promise.all(["502", "429", "503"].map((status) => client.ask(status, () => {})));
  now += 5000;
  assert.equal(client.ready(), true);
});

test("a refusal that says for how long is kept to, up to an hour", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const [said, wait] of [["2", 5000], ["90", 90_000], ["999999", 3_600_000], [new Date(TRADING + 120_000).toUTCString(), 120_000], ["soon", 5000]] as const) {
    let now = TRADING;
    const client = patient(() => Promise.reject(new HttpError(429, "refused", retryAfter(new Headers({ "retry-after": said }), now))), () => now);
    await client.ask("one", () => {});
    now += wait - 1;
    assert.equal(client.ready(), false, said);
    now += 1;
    assert.equal(client.ready(), true, said);
  }
});

test("a try that never comes back holds up the others no longer than a failure would", async (t) => {
  t.mock.method(console, "error", () => {});
  let now = TRADING, answer = (): Promise<Response> => Promise.reject(new HttpError(429, "refused"));
  const client = patient(() => answer(), () => now);
  await client.ask("one", () => {});
  now += 5000;
  answer = () => new Promise(() => {});
  void client.ask("two", () => {});
  assert.equal(client.ready(), false, "it alone tries");
  now += 10_000;
  assert.equal(client.ready(), true);
  answer = () => Promise.reject(new HttpError(404, "unknown"));
  await client.ask("three", () => {});
  assert.deepEqual([client.ready(), client.why()], [true, ""], "that Yahoo doesn't know a stock is an answer too");
});
