import assert from "node:assert/strict";
import { test } from "node:test";
import { cached } from "../src/server/db.ts";
import { HttpError, Limited, politeClient } from "../src/server/fetch.ts";
import { allowance, asVisitor, outgoing } from "../src/server/limits.ts";
import { patient } from "../src/server/patient.ts";

test("an allowance runs out, comes back with time, and is one name's own", () => {
  let now = 0;
  const take = allowance({ burst: 2, perSecond: 0.5 }, () => now);
  assert.deepEqual([take("a"), take("a"), take("a"), take("b")], [0, 0, 2, 0]);
  now = 1000;
  assert.equal(take("a"), 1); // asking doesn't make the wait longer
  now = 2000;
  assert.deepEqual([take("a"), take("a")], [0, 2]);
  now = 1e9;
  assert.deepEqual([take("a"), take("a"), take("a")], [0, 0, 2]); // never more than the burst
});

test("only so many names are remembered, and the one not seen for longest goes first", () => {
  const take = allowance({ burst: 1, perSecond: 0.001 }, () => 0, 2);
  take("a"); take("b"); take("a"); take("c");
  assert.ok(take("a") > 0);
  assert.equal(take("b"), 0);
});

test("requests to other servers count for the visitor behind them, and the download has no limit", () => {
  const refused = outgoing(() => 0), until = (names: string[], host: string) => {
    let n = 0;
    while (n < 1000 && !asVisitor(names, () => refused(host, 0))) n++;
    return n;
  };
  assert.equal(until(["a"], "data.sec.gov"), 240);
  assert.deepEqual(asVisitor(["a"], () => refused("data.sec.gov", 0)), { status: 429, seconds: 1 });
  // All visitors together: what is left for this host, though each of them has more.
  assert.equal(until(["b"], "data.sec.gov"), 160);
  assert.equal(asVisitor(["c"], () => refused("data.sec.gov", 0))?.status, 503);
  assert.equal(asVisitor(["c"], () => refused("query1.finance.yahoo.com", 0)), null);
  assert.deepEqual(asVisitor(["c"], () => refused("query2.finance.yahoo.com", 12_000)), { status: 503, seconds: 12 });
  for (let i = 0; i < 1000; i++) assert.equal(refused("data.sec.gov", 60_000), null);
});

test("a visitor isn't put in a queue that's too long, also after waiting for something else", async (t) => {
  t.mock.method(globalThis, "fetch", () => Promise.resolve(new Response("{}")));
  const get = politeClient(20_000);
  await get("https://example.com/");
  await assert.rejects(asVisitor(["d"], async () => { await Promise.resolve(); return get("https://example.com/"); }), (e) => e instanceof Limited && e.status === 503);
});

test("a visitor who asked too much doesn't stop live prices for the others", async (t) => {
  t.mock.method(console, "error", () => {});
  let error: Error = new Limited(429, 5);
  const client = patient(() => Promise.reject(error), () => 0);
  await client.ask("one", () => {});
  assert.ok(client.ready());
  error = new HttpError(429, "Yahoo's own");
  await client.ask("two", () => {});
  assert.ok(!client.ready());
});

test("who waits for the same thing as one who asked too much, asks for themselves", async () => {
  const job = (answer: () => Promise<string>) => cached("test:shared", 1000, answer);
  const first = job(async () => { await new Promise((r) => setTimeout(r, 5)); throw new Limited(429, 5); });
  const second = job(() => Promise.resolve("here"));
  await assert.rejects(first, Limited);
  assert.equal(await second, "here");
});
