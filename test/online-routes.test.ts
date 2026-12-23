import assert from "node:assert/strict";
import test from "node:test";
import { testD1 } from "./d1.ts";
import { makeLimits } from "../src/functions/limits.ts";
import { STARTER, starterList } from "../src/functions/lists.ts";
import { forgetOwn, startOwn } from "../src/functions/own.ts";
import { ownRoutes } from "../src/functions/own-routes.ts";
import { sessionsIn } from "../src/functions/sessions.ts";
import { makeTickets } from "../src/functions/ticket.ts";
import { whoAsks } from "../src/functions/who.ts";

function open() {
  const { d1: db, sqlite } = testD1();
  const sessions = sessionsIn(db, "anyone", { starting: [(d, person) => startOwn(d, person, [starterList])], forgetting: [forgetOwn] });
  const limits = makeLimits(db, undefined), app = ownRoutes(db, whoAsks(sessions, makeTickets("trial"), limits, async () => {}).bySession, limits);
  async function signIn(name: string) {
    const token = await sessions.begin({ google: name, name }, ""), { id } = (await sessions.find(token))!;
    return async (method: string, path: string, body?: unknown, meant = id) => {
      const res = await app.request(path, { method, headers: { cookie: `__Host-session=${token}`, "x-person": meant }, ...(body !== undefined && { body: JSON.stringify(body) }) });
      return { status: res.status, cache: res.headers.get("cache-control"), body: await res.json() as Record<string, unknown> & { id: number; name: string; symbols: string[] }[] };
    };
  }
  return { app, sqlite, sessions, signIn };
}

test("the page hears whether the host checks the alerts, with everything else that is new", async (t) => {
  const { sqlite, signIn } = open(), ann = await signIn("ann");
  const now = Date.parse("2026-12-22T17:30:00Z");
  sqlite.prepare("UPDATE alert_checks SET checked = ?").run(now - 20 * 60_000);
  t.mock.timers.enable({ apis: ["Date"], now });
  assert.equal((await ann("GET", "/own")).body.unchecked, now - 20 * 60_000);
  sqlite.prepare("UPDATE alert_checks SET checked = ?").run(now);
  assert.equal((await ann("GET", "/own")).body.unchecked, null);
});

test("an account begins with the starter list, whatever is asked for first", async () => {
  const { signIn } = open(), ann = await signIn("ann"), ben = await signIn("ben");
  const { body, cache } = await ann("GET", "/watch");
  assert.deepEqual([body, cache], [[{ id: 1, ...STARTER }], "no-store"]);
  assert.equal((await ben("PUT", "/own/note/BRK.B", "käse")).status, 200);
  assert.equal((await ben("GET", "/watch")).body.length, 1);
  assert.deepEqual(((await ben("GET", "/own")).body.items as { item: string }[]).map((i) => i.item), ["1", "BRK.B"]);
});

test("a visitor sees the starter list and nothing else", async () => {
  const { app } = open();
  assert.deepEqual(await (await app.request("/watch")).json(), [{ id: 0, ...STARTER }]);
  for (const [method, path] of [["GET", "/own"], ["POST", "/own"], ["PUT", "/own/note/A"], ["DELETE", "/own/note/A"], ["PUT", "/watch?name=x"], ["DELETE", "/watch/1"]] as const) {
    assert.equal((await app.request(path, { method })).status, 401, `${method} ${path}`);
  }
});

test("lists as the page asks for them", async () => {
  const { signIn } = open(), ann = await signIn("ann"), ben = await signIn("ben");
  const [, made] = (await ann("PUT", "/watch?name=Growth")).body;
  const at = `/watch/${made!.id}`;
  assert.deepEqual((await ann("PUT", `${at}?symbol=brk.b`)).body[1]!.symbols, ["BRK.B"]);
  assert.equal((await ann("PUT", `${at}?name=Best`)).body[1]!.name, "Best");
  assert.equal((await ann("PUT", `${at}?name=watchlist`)).status, 409);
  assert.equal((await ann("PUT", `${at}?symbol=%3Cb%3E`)).status, 400);
  await ben("GET", "/watch");
  assert.equal((await ben("PUT", `${at}?symbol=AAPL`)).status, 404);
  assert.deepEqual((await ann("DELETE", `${at}?symbol=BRK.B`)).body[1]!.symbols, []);
  assert.deepEqual((await ann("PUT", `${at}?symbol=A,B,b,C`)).body[1]!.symbols, ["A", "B", "C"]);
  assert.deepEqual((await ann("DELETE", `${at}?symbol=A,C`)).body[1]!.symbols, ["B"]);
  assert.deepEqual((await ann("PUT", `${at}?symbol=C,A&first`)).body[1]!.symbols, ["C", "A", "B"]);
  assert.equal((await ann("PUT", `${at}?symbol=D,%3Cb%3E`)).status, 400);
  assert.deepEqual((await ann("DELETE", `${at}?symbol=A,B,C`)).body[1]!.symbols, []);
  assert.equal((await ann("DELETE", at)).body.length, 1);
  assert.equal((await ann("DELETE", "/watch/1")).status, 409);
});

test("things of one's own: kept, taken along, deleted, and refused where they aren't right", async () => {
  const { signIn } = open(), ann = await signIn("ann");
  const { body } = await ann("POST", "/own", { items: [{ kind: "flag", item: "AAPL", value: "red" }] });
  assert.deepEqual([body.left, (body.items as unknown[]).length], [[], 2]);
  const { changed } = (await ann("DELETE", "/own/flag/AAPL")).body;
  assert.deepEqual((await ann("GET", `/own?since=${String(body.now)}`)).body.items, [{ kind: "flag", item: "AAPL", value: null, changed }]);
  assert.equal((await ann("PUT", "/own/note/A%2FB", "x")).status, 200);
  assert.deepEqual((await ann("PUT", "/own", { items: [{ kind: "flag", item: "A", value: 1 }, { kind: "note", item: "A/B", value: null }] })).body, { left: [] });
  for (const [method, path, sent, status] of [
    ["GET", "/own?since=-1", undefined, 400], ["PUT", "/own/other/A", "x", 404], ["PUT", "/own/note/A", null, 400],
    ["PUT", "/own/note/A", "x".repeat(64_000), 413], ["PUT", "/own/note/A", "x".repeat(300_000), 413], ["POST", "/own", { items: [1] }, 400], ["PUT", "/own", { items: [1] }, 400], ["PUT", "/own", {}, 400], ["POST", "/own", 5, 400],
  ] as const) assert.equal((await ann(method, path, sent)).status, status, `${method} ${path}`);
  assert.equal((await ann("PUT", "/own/note/A", "x", "2")).status, 412);
});

test("after deleting the account nothing is there, and the next sign-in begins anew", async () => {
  const { sessions, signIn, sqlite } = open(), ann = await signIn("ann");
  await ann("PUT", "/own/note/A", "x");
  await sessions.forget(String(sqlite.prepare("SELECT id FROM people").get()!.id));
  assert.equal((await ann("PUT", "/own/note/A", "x")).status, 401);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM own").get()!.n, 0);
  const again = await signIn("ann");
  assert.deepEqual(((await again("GET", "/own")).body.items as { kind: string }[]).map((i) => i.kind), ["list"]);
});

test("copying a list preserves its stock order and leaves the original independent", async () => {
  const { signIn } = open(), ann = await signIn("ann");
  const copy = await ann("PUT", "/watch?name=Copy&copy=1");
  assert.deepEqual(copy.body[1]!.symbols, STARTER.symbols);
  assert.equal((await ann("PUT", "/watch?name=Gone&copy=9999")).status, 404);
  await ann("DELETE", "/watch/1?symbol=NVDA");
  assert.deepEqual((await ann("GET", "/watch")).body[1]!.symbols, STARTER.symbols);
});
