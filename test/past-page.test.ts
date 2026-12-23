import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { api, post } from "../src/web/api.ts";
import { addressOf, dated, readAddress, setPastDay } from "../src/web/past.ts";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; setPastDay(null); });

// A browser that holds nothing yet.
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });

test("on a past day every question carries the day, and what can't be dated isn't asked", async () => {
  const asked: string[] = [];
  globalThis.fetch = (async (path: string) => {
    // No ready-made files here: the server is asked.
    if (path === "/n/current") return new Response("", { status: 404 });
    asked.push(path);
    return new Response("{}");
  }) as typeof fetch;
  setPastDay("2026-03-13");
  await api("history/V");
  await post("values", {});
  await api("search?q=V");
  await assert.rejects(api("news/V"), /past day/);
  await assert.rejects(post("live", {}), /past day/);
  await assert.rejects(api("company-ratings"), /past day/);
  assert.deepEqual(asked, ["/api/history/V?day=2026-03-13", "/api/values?day=2026-03-13", "/api/search?q=V"]);
  assert.equal(dated("intraday/V?every=5", null), "intraday/V?every=5");
  assert.equal(dated("row/V?x=1", "2026-03-13"), "row/V?x=1&day=2026-03-13");
});

test("an answer about a day the page no longer shows reaches nobody", async () => {
  let answer: (r: Response) => void = () => {};
  globalThis.fetch = (() => new Promise((done) => { answer = done; })) as typeof fetch;
  let reached = false;
  const late = api("ratings").then(() => { reached = true; }, () => { reached = true; });
  setPastDay("2026-03-13");
  answer(new Response("{}"));
  await Promise.race([late, new Promise((done) => setTimeout(done, 20))]);
  assert.equal(reached, false);
});

test("a past day the server gave up on is asked for again, unless the page has moved on", async () => {
  let asked = 0;
  globalThis.fetch = (async () => new Response("{}", { status: ++asked === 1 ? 409 : 200 })) as typeof fetch;
  setPastDay("2026-03-13");
  assert.deepEqual(await api("ratings"), {});
  assert.equal(asked, 2);
  const signals: AbortSignal[] = [];
  globalThis.fetch = (async (_: string, init: RequestInit) => { signals.push(init.signal!); return new Promise(() => {}); }) as typeof fetch;
  void api("ratings");
  // Whether the files have it is looked up first.
  await new Promise((done) => setImmediate(done));
  setPastDay("2026-03-12");
  assert.equal(signals[0]!.aborted, true);
});

test("the address holds the stock and the day", () => {
  assert.deepEqual(readAddress("#nvda@2026-03-13"), { symbol: "NVDA", day: "2026-03-13" });
  assert.deepEqual(readAddress("#%5EGSPC"), { symbol: "^GSPC", day: null });
  assert.deepEqual(readAddress("#V@soon"), { symbol: "V", day: null });
  assert.deepEqual(readAddress(""), { symbol: "", day: null });
  assert.equal(addressOf("V", "2026-03-13"), "V@2026-03-13");
  assert.equal(addressOf("V", null), "V");
});
