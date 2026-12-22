import assert from "node:assert/strict";
import { test } from "node:test";
import { refusal, Refused, UsedUp, type Server } from "../src/web/own.ts";
import { endSession, makeSync, serverFor } from "../src/web/sync.ts";

const nowhere = {} as Server;

test("one round at a time, and what was asked for during one follows once", async () => {
  let rounds = 0, atOnce = 0, most = 0;
  const own = {
    async send() {
      most = Math.max(most, ++atOnce);
      await new Promise((done) => setTimeout(done, 5));
      atOnce--;
      return null;
    },
    async fetch() { rounds++; },
  };
  const sync = makeSync(own, () => nowhere, { ended: assert.fail, usedUp: assert.fail, problem: assert.fail });
  await Promise.all([sync.now(), sync.now(), sync.now()]);
  assert.deepEqual([rounds, most], [2, 1]);
});

test("an ended session and someone else's are told of; a lost connection isn't, and doesn't end the rounds", async () => {
  const said: string[] = [];
  let why: Error = new TypeError("no connection");
  const own = { send: () => Promise.reject(why), fetch: async () => {} };
  const sync = makeSync(own, () => nowhere, { ended: () => said.push("ended"), usedUp: () => said.push("used up"), problem: (text) => said.push(text) });
  for (const next of [why, new Refused(503, "busy"), new Refused(401, ""), new Refused(412, ""), new UsedUp()]) {
    why = next;
    await sync.now();
  }
  assert.deepEqual(said, ["ended", "ended", "used up"]);
});

test("every request says whose things it is about, and names the item as the server reads it", async () => {
  const asked: [string, string, string | undefined, unknown][] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (address: string, init: RequestInit) => {
    asked.push([init.method!, address, (init.headers as Record<string, string>)["X-Person"], init.body]);
    return Response.json({ now: 1, whole: false, items: [] });
  }) as typeof fetch;
  try {
    const server = serverFor("7");
    await server.since(null);
    await server.since(5);
    await server.put("note/^GSPC", "text");
    await server.remove("layout/a/b");
    await server.along([]);
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(asked, [
    ["GET", "/api/own", "7", undefined], ["GET", "/api/own?since=5", "7", undefined], ["PUT", "/api/own/note/%5EGSPC", "7", '"text"'],
    ["DELETE", "/api/own/layout/a%2Fb", "7", undefined], ["POST", "/api/own", "7", '{"items":[]}'],
  ]);
});

test("signing out names the person of the session, whoever's copy is here", async () => {
  const real = globalThis.fetch, asked: unknown[] = [];
  let status = 204;
  globalThis.fetch = (async (path: string, init: RequestInit) => {
    asked.push([path, init.method, init.headers]);
    if (!status) throw new TypeError("no connection");
    return new Response(null, { status });
  }) as typeof fetch;
  try {
    const said: string[] = [];
    for (status of [204, 401, 412, 503, 0]) said.push(await endSession("/auth/out", "8"));
    assert.deepEqual(said, ["done", "done", "someone else", "no answer", "no answer"]);
    assert.deepEqual(asked[0], ["/auth/out", "POST", { "X-Person": "8" }]);
  } finally {
    globalThis.fetch = real;
  }
});

test("the host's limit for the day is told from our own, which says when to come back", () => {
  assert.ok(refusal(new Response("", { status: 429 })) instanceof UsedUp);
  assert.ok(!(refusal(new Response("", { status: 429, headers: { "retry-after": "20" } })) instanceof UsedUp));
  assert.equal(refusal(new Response("", { status: 429 }), "Enough for today.").message, "Enough for today.");
});
