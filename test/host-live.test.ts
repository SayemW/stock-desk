// Live prices at the host: the same answer as at home, nothing under way shared, and a count of its own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Hono } from "hono";
import { DAY_LIVE, makeLimits } from "../src/functions/limits.ts";
import { liveRoutes } from "../src/functions/live.ts";
import { testD1 } from "./d1.ts";

const TRADING = Date.parse("2026-12-22T17:40:00Z");
const spark = (symbol: string, at: number) => ({ symbol, response: [{ meta: { chartPreviousClose: 100 }, timestamp: [at / 1000], indicators: { quote: [{ close: [105] }] } }] });
const chart = (at: number) => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "America/New_York", chartPreviousClose: 100, currentTradingPeriod: { regular: { end: Date.parse("2026-12-22T21:00:00Z") / 1000 } } },
  timestamp: [at / 1000], indicators: { quote: [{ open: [101], high: [104], low: [99], close: [103], volume: [5000] }] },
}] } });

/** The routes with a made-up Yahoo and a clock that the test moves. `slower` is what the count says. */
function open({ slower = 1 } = {}) {
  const state = { now: TRADING, status: 200 }, asked: [url: string, seconds: number][] = [], counted: string[] = [];
  let hold: Promise<void> | null = null;
  const checks = { byTicketCounting: (count: (id: string) => Promise<unknown>) => async (_: unknown, next: () => Promise<void>) => { await count("ann"); await next(); } } as unknown as Parameters<typeof liveRoutes>[0];
  const limits = { live: async (id: string) => { counted.push(id); return slower; } } as unknown as Parameters<typeof liveRoutes>[1];
  const app = new Hono().route("/api", liveRoutes(checks, limits, async (url, seconds) => {
    asked.push([url, seconds]);
    await hold;
    if (state.status !== 200) return new Response("no", { status: state.status, headers: state.status === 429 ? { "retry-after": "30" } : {} });
    return Response.json(url.includes("/spark?") ? { spark: { result: new URL(url).searchParams.get("symbols")!.split(",").map((s) => spark(s, state.now)) } } : chart(state.now));
  }, () => state.now));
  const ask = async (body: unknown) => app.request("/api/live", { method: "POST", body: JSON.stringify(body) });
  return { state, asked, counted, ask, hold: (until: Promise<void> | null) => (hold = until) };
}

test("the open stock and the rows are answered as at home, and what is fresh isn't asked for again", async () => {
  const { ask, asked, state, counted } = open();
  const first = await ask({ symbols: ["BRK.B", "NVDA"], open: "NVDA" }), answer = await first.json() as { phase: string; today: { bar: { close: number } }; quotes: Record<string, { price: number }> };
  assert.equal(first.headers.get("cache-control"), "no-store");
  assert.deepEqual([answer.phase, answer.today.bar.close, answer.quotes.NVDA!.price, answer.quotes["BRK.B"]!.price], ["open", 103, 103, 105]);
  assert.ok(!("slower" in answer));
  assert.deepEqual(asked.map(([url, seconds]) => [url.includes("/spark?"), seconds]), [[false, 4], [true, 15]]);
  state.now += 5000;
  await ask({ symbols: ["BRK.B", "NVDA"], open: "NVDA" });
  assert.equal(asked.length, 3, "only the open stock's bar");
  assert.deepEqual(counted, ["ann", "ann"]);
});

test("the rows' prices before the open are kept for the better part of a minute", async () => {
  const { ask, asked, state } = open();
  state.now = Date.parse("2026-12-23T13:00:00Z");
  assert.equal((await ask({ symbols: ["AAPL", "NVDA"], open: null })).status, 200);
  assert.deepEqual(asked.map(([url, seconds]) => [url.includes("/spark?"), url.includes("includePrePost=true"), seconds]), [[true, true, 50]]);
  await ask({ symbols: ["NVDA"], open: null });
  assert.equal(asked.length, 1);
});

test("a call never waits for another's request", async () => {
  const { ask, asked, hold } = open();
  let go = () => {};
  void hold(new Promise((r) => (go = r)));
  const first = ask({ symbols: ["AAPL"], open: null });
  await new Promise((r) => setTimeout(r, 20));
  void hold(null);
  const second = await ask({ symbols: ["AAPL"], open: null });
  assert.ok("AAPL" in ((await second.json()) as { quotes: object }).quotes, "answered while the first still waits");
  assert.equal(asked.length, 2);
  go();
  assert.equal((await first).status, 200);
});

test("after a refusal by Yahoo nobody asks for as long as it says, and the answer is what there is", async () => {
  const { ask, asked, state } = open();
  state.status = 429;
  assert.equal((await ask({ symbols: ["AAPL"], open: null })).status, 200);
  state.now += 29_000;
  assert.equal(((await (await ask({ symbols: ["MSFT"], open: "MSFT" })).json()) as { late: string }).late, "429");
  assert.equal(asked.length, 1);
  state.now += 1000;
  state.status = 200;
  await ask({ symbols: ["MSFT"], open: null });
  assert.equal(asked.length, 2);
});

test("after an answer that failed on the way it's asked again five seconds later", async () => {
  const { ask, asked, state } = open();
  state.status = 502;
  assert.equal((await ask({ symbols: ["AAPL"], open: null })).status, 200);
  state.status = 200;
  state.now += 4900;
  await ask({ symbols: ["AAPL"], open: null });
  assert.equal(asked.length, 1);
  state.now += 100;
  assert.ok("AAPL" in ((await (await ask({ symbols: ["AAPL"], open: null })).json()) as { quotes: object }).quotes);
  assert.equal(asked.length, 2);
});

test("a wrong question asks nobody, and the page hears when to ask less", async () => {
  const { ask, asked } = open({ slower: 3 });
  for (const body of [null, {}, { symbols: ["../x"] }, { symbols: [], open: 5 }, { symbols: Array.from({ length: 81 }, (_, i) => `A${i}`) }]) assert.equal((await ask(body)).status, 400);
  assert.equal((await ask({ symbols: ["A".repeat(5000)] })).status, 413);
  assert.equal(asked.length, 0);
  assert.equal(((await (await ask({ symbols: ["A"], open: null })).json()) as { slower: number }).slower, 3);
});

test("live calls are counted apart, one in fifty, up to the day's most; near the host's own most everybody asks less", async () => {
  const { d1, sqlite } = testD1({ asked: [] });
  const cols = sqlite.prepare("PRAGMA table_info(people)").all() as { name: string; notnull: number; dflt_value: unknown; type: string }[];
  const add = (id: string) => { const set = cols.filter((c) => c.name === "id" || (c.notnull && c.dflt_value === null)); sqlite.prepare(`INSERT INTO people (${set.map((c) => c.name)}) VALUES (${set.map(() => "?")})`).run(...set.map((c) => (c.name === "id" ? id : c.type === "INTEGER" ? 1 : `${id} ${c.name}`))); };
  add("ann"); add("ben");
  let random = 0.5, now = TRADING;
  const limits = makeLimits(d1, undefined, { now: () => now, random: () => random });
  const live = () => sqlite.prepare("SELECT live, calls FROM days WHERE person = 'ann'").get() as { live: number; calls: number } | undefined;
  assert.equal(await limits.live("ann"), 1);
  assert.equal(live(), undefined, "most calls write nothing");
  random = 0;
  await limits.live("ann");
  assert.deepEqual({ ...live() }, { live: 50, calls: 0 });
  sqlite.exec(`UPDATE days SET live = ${DAY_LIVE - 50}`);
  await limits.live("ann");
  await assert.rejects(limits.live("ann"), (err: { status: number }) => err.status === 429);
  assert.equal(await limits.live("ben"), 1, "the others go on");
  sqlite.exec("UPDATE days SET live = 61000 WHERE person = 'ben'");
  assert.equal(await limits.live("cy"), 3);
  sqlite.exec("UPDATE days SET live = 90000 WHERE person = 'ben'");
  assert.equal(await limits.live("cy"), 12);
  now += 86_400_000;
  assert.equal(await limits.live("ann"), 1, "a new day");
});
