// The lists and the kept things over the real server, asked by two people and by nobody.
import assert from "node:assert/strict";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { after, test } from "node:test";
import { db } from "../src/server/db.ts";
import { readOnline, ruleOf } from "../src/server/online.ts";
import { NAMES } from "../src/server/routes.ts";
import { makeServer } from "../src/server/server.ts";
import { beginSession, personOf } from "../src/server/sessions.ts";
import { listen } from "./google.ts";

mkdirSync("dist", { recursive: true });
if (!existsSync("dist/sign-in.html")) writeFileSync("dist/sign-in.html", readFileSync("src/web/sign-in.html"));

// Nothing here may ask Yahoo or SEC.
const { fetch: real } = globalThis;
globalThis.fetch = async (to, init) => {
  if (!["127.0.0.1", "localhost"].includes(new URL(to instanceof Request ? to.url : to).hostname)) throw new Error("No connection in tests");
  return real(to, init);
};

const servers: Server[] = [];
after(() => servers.forEach((s) => { s.closeAllConnections(); s.close(); }));
const run = async (server: Server) => { servers.push(server); return listen(server, 0); };

const ADDRESS = "https://desk.example.com";
const online = readOnline({ GOOGLE_CLIENT_ID: "desk", GOOGLE_CLIENT_SECRET: "trial", ADDRESS, WHO: "anyone" })!;
const desk = await run(makeServer(online, "127.0.0.1"));

/** The headers of a page that `name` has signed in on. */
function signedIn(name: string) {
  const token = beginSession(db, { google: name, name }, ruleOf(online));
  return { cookie: `__Host-session=${token}`, "x-person": String(personOf(db, token, ruleOf(online))!.id) };
}

let visitors = 0;
function as(name: string | null, at = desk, origin = ADDRESS) {
  const headers: Record<string, string> = { origin, "content-type": "application/json" };
  // Each from an address of its own, as there's a limit to what one may ask.
  if (at === desk) headers["x-forwarded-for"] = `10.0.0.${++visitors}`;
  if (name) Object.assign(headers, signedIn(name));
  return async (method: string, path: string, value?: unknown) => {
    const res = await fetch(`${at}/api/${path}`, { method, headers, body: value === undefined ? undefined : JSON.stringify(value) });
    return { status: res.status, body: await res.json() as unknown, kept: res.headers.get("cache-control") };
  };
}
type List = { id: number; name: string; symbols: string[] };

test("things are kept, read, taken along and deleted by their own person only", async () => {
  const [ann, ben, nobody] = [as("ann"), as("ben"), as(null)];
  const item = encodeURIComponent("A/B é?");
  const { status, body } = await ann("PUT", `own/note/${item}`, { text: "mine" });
  assert.equal(status, 200);
  const all = await ann("GET", "own");
  assert.equal(all.kept, "no-store");
  assert.deepEqual(all.body, { now: (body as { changed: number }).changed, whole: true, items: [{ kind: "note", item: "A/B é?", value: { text: "mine" }, changed: (body as { changed: number }).changed }] });

  assert.deepEqual((await ben("GET", "own") as { body: { items: unknown[] } }).body.items, []);
  await ben("DELETE", `own/note/${item}`);
  assert.equal((await ann("GET", "own") as { body: { items: unknown[] } }).body.items.length, 1);
  const took = await ann("POST", "own", { items: [{ kind: "part", item: "table", value: 1 }, { kind: "note", item: "A/B é?", value: "old" }] });
  assert.deepEqual((took.body as { items: { value: unknown }[] }).items.map((i) => i.value), [{ text: "mine" }, 1]);
  assert.equal((await ann("DELETE", `own/note/${item}`)).status, 200);
  assert.deepEqual((await ann("PUT", "own", { items: [{ kind: "flag", item: "AAPL", value: 1 }, { kind: "part", item: "table", value: null }] })).body, { left: [] });
  assert.deepEqual((await ann("GET", "own") as { body: { items: { item: string }[] } }).body.items.map((i) => i.item), ["AAPL"]);

  const asked: [string, string, unknown?][] = [["GET", "own"], ["POST", "own", { items: [] }], ["PUT", "own", { items: [] }], ["PUT", "own/note/A", 1], ["DELETE", "own/note/A"]];
  for (const [method, path, value] of asked) assert.equal((await nobody(method, path, value)).status, 401, `${method} ${path}`);
});

test("wrong requests get a plain error", async () => {
  const ann = as("ann");
  const asked: [string, string, unknown, number][] = [
    ["GET", "own?since=x", undefined, 400], ["GET", "own?since=-1", undefined, 400], ["POST", "own", { items: 1 }, 400], ["POST", "own", { items: [null] }, 400],
    ["POST", "own", 5, 400], ["PUT", "own", 1, 400], ["GET", "own/note/A", undefined, 405], ["PUT", "own/other/A", 1, 404], ["PUT", "own/note", 1, 400],
    ["PUT", "own/note/A", undefined, 400], ["PUT", "own/note/A", "x".repeat(70_000), 413], ["PUT", "own/note/A", "x".repeat(210_000), 413],
  ];
  for (const [method, path, value, status] of asked) {
    const got = await ann(method, path, value);
    assert.equal(got.status, status, `${method} ${path}`);
    assert.equal(typeof (got.body as { error: unknown }).error, "string");
  }
});

test("a list answers its owner only; for others it isn't there", async () => {
  const [ann, ben, nobody] = [as("ann"), as("ben"), as(null)];
  const mine = ((await ann("PUT", "watch?name=Focus")).body as List[]).find((l) => l.name === "Focus")!;
  const before = (await ben("GET", "watch")).body;
  assert.equal((await ben("PUT", `watch?name=Copy&copy=${mine.id}`)).status, 404);
  for (const [method, path] of [["PUT", `watch/${mine.id}?name=Taken`], ["DELETE", `watch/${mine.id}`], ["DELETE", `watch/${mine.id}?symbol=AAPL`]] as const) {
    const [others, missing] = [await ben(method, path), await ben(method, path.replace(String(mine.id), "999999"))];
    assert.deepEqual([others.status, others.body], [404, missing.body], path);
    assert.equal((await nobody(method, path)).status, 401);
  }
  assert.deepEqual((await ben("GET", "watch")).body, before);
  assert.deepEqual(((await ann("GET", "watch")).body as List[]).find((l) => l.id === mine.id), mine);
  assert.equal((await nobody("PUT", "watch?name=x")).status, 401);
});

test("a deleted account is gone with everything, in all its browsers", async () => {
  const [one, two, ben] = [as("cat"), as("cat"), as("ben")];
  await one("PUT", "own/note/AAPL", 1);
  const elsewhere = await fetch(`${desk}/auth/forget`, { method: "POST", headers: { origin: "https://example.com", ...signedIn("cat") } });
  assert.deepEqual([elsewhere.status, (await one("GET", "own")).status], [403, 200]);
  const gone = await fetch(`${desk}/auth/forget`, { method: "POST", headers: { origin: ADDRESS, ...signedIn("cat") } });
  assert.equal(gone.status, 204);
  assert.match(gone.headers.getSetCookie()[0]!, /^__Host-session=; Max-Age=0;/);
  for (const ask of [one, two]) assert.equal((await ask("GET", "own")).status, 401);
  assert.equal((await ben("GET", "own")).status, 200);
  assert.deepEqual((await as("cat")("GET", "own") as { body: { items: unknown[] } }).body.items, []);
});

test("a tab still open for one person does nothing to the next, who signed in in another tab", async () => {
  const [ann, ben] = [signedIn("ann"), signedIn("ben")];
  const lists = (await as("ben")("GET", "watch")).body;
  const ask = async (method: string, path: string, headers: Record<string, string>) => {
    const res = await fetch(`${desk}/${path}`, { method, headers: { origin: ADDRESS, "content-type": "application/json", ...headers }, body: method === "PUT" || path === "api/own" && method === "POST" ? "{}" : undefined });
    await res.arrayBuffer();
    return res.status;
  };
  const asked = [["GET", "api/own"], ["POST", "api/own"], ["PUT", "api/own/note/A"], ["DELETE", "api/own/note/A"], ["POST", "auth/forget"], ["GET", "api/watch"], ["PUT", "api/watch?name=Tab"]] as const;
  for (const [method, path] of asked) {
    assert.equal(await ask(method, path, { cookie: ben.cookie, "x-person": ann["x-person"] }), 412, `${method} ${path}`);
    // The session ended.
    assert.equal(await ask(method, path, { "x-person": ann["x-person"] }), 401, `${method} ${path}`);
    // What only the page's own parts ask has to say it; the lists are asked at home too.
    if (!path.includes("watch")) assert.equal(await ask(method, path, { cookie: ben.cookie }), 400, `${method} ${path}`);
  }
  assert.deepEqual((await as("ben")("GET", "watch")).body, lists);
  assert.deepEqual((await as("ben")("GET", "own") as { body: { items: unknown[] } }).body.items, []);
});

test("at home the lists are there without signing in, and the rest stays in the browser", async () => {
  const at = await run(makeServer(null, "127.0.0.1")), home = as(null, at, at);
  assert.equal(((await home("GET", "watch")).body as List[])[0]!.symbols.length, 12);
  assert.equal(((await home("PUT", "watch?name=Home")).body as List[]).length, 2);
  for (const [method, path, value] of [["GET", "own"], ["PUT", "own/note/A", 1]] as const) assert.equal((await home(method, path, value)).status, 404);
});

test("a visitor can change nothing, at any address by any method, and sees nothing that is somebody's", async () => {
  const ann = as("ann"), visitor = new Map(NAMES.map((name) => [name, as(null)]));
  await ann("PUT", "own/note/SECRET", "SECRET");
  await ann("PUT", "watch?name=SECRET");
  const tables = ["own", "own_forgotten", "watchlists", "watchlist_members", "people", "sessions"];
  const kept = () => JSON.stringify(tables.map((table) => db.prepare(`SELECT * FROM ${table}`).all()));
  const before = kept();
  const asked = NAMES.flatMap((name) => ["GET", "POST", "PUT", "DELETE"].flatMap((method) => [name, `${name}/1`, `${name}/note/SECRET`].map((path) => [method, path] as const)));
  // All at once, as each that asks for the list of stocks waits for it to fail.
  await Promise.all(asked.map(async ([method, path]) => {
    const { body } = await visitor.get(path.split("/")[0]!)!(method, path, method === "GET" ? undefined : {});
    assert.ok(!JSON.stringify(body).includes("SECRET"), `${method} ${path}`);
  }));
  assert.equal(kept(), before);
});
