import assert from "node:assert/strict";
import { test } from "node:test";
import { cached } from "../src/server/db.ts";
import { HttpError, Limited, politeClient } from "../src/server/fetch.ts";
import { allowance, asVisitor, outgoing } from "../src/server/limits.ts";
import { history } from "../src/server/yahoo.ts";
import { tickerList } from "../src/server/sec.ts";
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
  await assert.rejects(client.ask("one", () => {}), Limited);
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

test("what one visitor's limit left out isn't kept for the others", async (t) => {
  // After a session, with a clock that stands still so that nothing comes back to the visitor.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-22T22:00:00Z") });
  // A rise on little volume that no split explains, so that Yahoo is asked again whether today began with one.
  const prices = [1, 1, 20], timestamp = [18, 21, 22].map((day) => Date.parse(`2026-12-${day}T14:30:00Z`) / 1000);
  const quote = { open: prices, high: prices, low: prices, close: prices, volume: [2000, 2000, 100] };
  const chart = { chart: { result: [{ meta: { exchangeTimezoneName: "America/New_York" }, timestamp, indicators: { quote: [quote] } }] } };
  let looks = 0, lists = 0;
  t.mock.method(globalThis, "fetch", (url: string) => {
    if (url.includes("company_tickers")) { lists++; return Promise.resolve(Response.json({ 0: { ticker: "AAA", cik_str: 7 } })); }
    if (url.includes("range=1d")) looks++;
    return Promise.resolve(Response.json(chart));
  });
  // One request is all that the first visitor has left.
  const spend = politeClient(0);
  for (let i = 0; i < 239; i++) await asVisitor(["spent"], () => spend("https://example.com/"));
  await assert.rejects(asVisitor(["spent"], () => history("LIMITED")), Limited);
  assert.equal(looks, 0);
  await assert.rejects(asVisitor(["spent"], tickerList), Limited);
  assert.equal(lists, 0);
  await asVisitor(["other"], () => history("LIMITED"));
  assert.equal(looks, 1);
  assert.deepEqual(await asVisitor(["other"], tickerList), { AAA: 7 });
});

test("live prices that one visitor may not ask for are asked for by the next who waits for them", async () => {
  const answers = [() => Promise.reject(new Limited(429, 5)), () => Promise.resolve(Response.json("here"))];
  const client = patient(() => answers.shift()!(), () => 0), taken: unknown[] = [];
  const first = client.ask("one", (a) => taken.push(a)), second = client.ask("one", (a) => taken.push(a));
  await assert.rejects(first, Limited);
  await second;
  assert.deepEqual(taken, ["here"]);
});
