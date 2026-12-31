// The host's answers from Yahoo: what is asked, what of the answer goes out, and what a refusal looks like.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Hono } from "hono";
import { yahooRoutes } from "../src/functions/yahoo.ts";

const refusing = (status: number) => () => new Response("Yahoo's words", { status });

/** The routes with a Yahoo that answers as given, and someone signed in or not. */
function open(answer: (url: string) => Response, isIn = true) {
  const asked: string[] = [], counted: string[] = [];
  const checks = { byTicket: async (c: { set(key: string, value: string): void; json(body: unknown, status: number): Response }, next: () => Promise<void>) => {
    if (!isIn) return c.json({ error: "Please sign in." }, 401);
    c.set("person", "ann");
    return next();
  } } as unknown as Parameters<typeof yahooRoutes>[0];
  const limits = { stocks: async (person: string, symbols: string[]) => void counted.push(`${person} ${symbols}, ${asked.length} asked`) } as unknown as Parameters<typeof yahooRoutes>[1];
  const app = new Hono().route("/api", yahooRoutes(checks, limits, async (url) => {
    asked.push(url);
    return answer(url);
  }));
  return { asked, counted, ask: (path: string) => app.request(`/api${path}`) };
}

test("the history and the minutes are Yahoo's own answer, unread and without its headers", async () => {
  const { ask, asked, counted } = open(() => new Response("not even JSON", { headers: { "content-encoding": "gzip", "set-cookie": "a=b", "cache-control": "public" } }));
  const history = await ask("/history/BRK.B");
  assert.deepEqual([...history.headers], [["cache-control", "private, max-age=900"], ["content-encoding", "gzip"], ["content-type", "application/json"], ["x-form", "yahoo"]]);
  assert.equal(await history.text(), "not even JSON");
  assert.equal((await ask("/intraday/AAPL?every=15")).headers.get("x-form"), "yahoo");
  assert.match(asked[0]!, /\/chart\/BRK-B\?period1=-\d+&period2=9999999999&interval=1d&events=div%7Csplit$/);
  assert.match(asked[1]!, /\/chart\/AAPL\?range=60d&interval=15m&includePrePost=false$/);
  assert.deepEqual(counted, ["ann BRK.B, 0 asked", "ann AAPL, 1 asked"], "counted before Yahoo is asked");
});

test("of a fund two years are enough to open it", async () => {
  const { ask, asked } = open(() => new Response("{}"));
  assert.equal((await ask("/history/SPY?recent=1")).headers.get("x-form"), "yahoo");
  assert.match(asked[0]!, /\/chart\/SPY\?range=2y&interval=1d&events=div%7Csplit$/);
});

test("a young stock's hours come from the shorter range", async () => {
  const { ask, asked } = open((url) => url.includes("730d") ? refusing(422)() : new Response("{}"));
  assert.equal((await ask("/intraday/NEW?every=60")).status, 200);
  assert.deepEqual(asked.map((url) => /range=(\w+)/.exec(url)![1]), ["730d", "2y"]);
});

test("for what is new since the last bar, only the latest day is asked for", async () => {
  const { ask, asked } = open(() => new Response("{}"));
  await ask("/intraday/AAPL?every=5&since=1766430000");
  assert.match(asked[0]!, /range=1d&interval=5m/);
});

test("a refusal is never a 429, as the page would take it for the end of the day", async () => {
  for (const [given, status] of [[429, 502], [401, 502], [302, 502], [500, 502], [404, 404]] as const) {
    for (const path of ["/history/AAPL", "/intraday/AAPL"]) {
      const answer = await open(refusing(given)).ask(path);
      assert.deepEqual([answer.status, answer.headers.get("cache-control"), answer.headers.get("x-form")], [status, "no-store", null], `${given} ${path}`);
      assert.doesNotMatch(await answer.text(), /Yahoo's words/);
    }
  }
  const { ask } = open(() => { throw new Error("no way there"); });
  for (const path of ["/history/AAPL", "/news/AAPL"]) assert.equal((await ask(path)).status, 502, path);
  assert.equal((await open(refusing(429)).ask("/news/AAPL")).status, 502);
  assert.equal((await open(() => new Response("<html>")).ask("/news/AAPL")).status, 502);
});

test("news are read here; without a ticket or with odd minutes Yahoo isn't asked", async () => {
  const news = [{ title: "A", link: "https://example.com/a", publisher: "P", providerPublishTime: 1, relatedTickers: ["BRK-B"] }];
  assert.deepEqual((await (await open(() => Response.json({ news })).ask("/news/BRK.B")).json() as { title: string }[]).map((n) => n.title), ["A"]);
  const visitor = open(() => new Response("{}"), false), odd = open(() => new Response("{}"));
  for (const path of ["/history/A", "/intraday/A", "/news/A"]) assert.equal((await visitor.ask(path)).status, 401, path);
  assert.equal((await odd.ask("/intraday/A?every=7")).status, 400);
  assert.deepEqual([...visitor.asked, ...odd.asked, ...odd.counted], []);
});
