// Signing in, from Google's page to signing out, and what nobody else gets: on the real server, with
// a stand-in for Google.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request, type Server } from "node:http";
import { after, test } from "node:test";
import { db } from "../src/server/db.ts";
import { readOnline } from "../src/server/online.ts";
import { NAMES } from "../src/server/routes.ts";
import { makeServer } from "../src/server/server.ts";
import { personOf, SESSION_DAYS } from "../src/server/sessions.ts";
import { fakeGoogle, listen } from "./google.ts";

// The page is there without a build.
mkdirSync("dist", { recursive: true });
for (const page of ["sign-in.html", "privacy.html"]) if (!existsSync(`dist/${page}`)) writeFileSync(`dist/${page}`, readFileSync(`src/web/${page}`));

const servers: Server[] = [];
after(() => servers.forEach((s) => { s.closeAllConnections(); s.close(); }));
const run = async (server: Server, port = 0) => { servers.push(server); return listen(server, port); };

let claims: (given: Record<string, unknown>) => Record<string, unknown> = (given) => given;
const google = await run(fakeGoogle({ change: (given) => claims(given) }));

/** A server with these settings, at an address it knows. */
async function open(settings: Record<string, string> = {}) {
  const at = await run(makeServer(null, "127.0.0.1")), port = Number(new URL(at).port);
  const placeholder = servers.pop()!;
  await new Promise((done) => placeholder.close(done));
  const online = readOnline({ GOOGLE_CLIENT_ID: "desk", GOOGLE_CLIENT_SECRET: "trial", ADDRESS: at, GOOGLE_STAND_IN: google, INVITED: "ann@example.com", ...settings })!;
  return run(makeServer(online, "127.0.0.1"), port);
}

/** A browser as far as signing in needs one: it keeps cookies and doesn't follow by itself. */
function browser() {
  const jar = new Map<string, string>();
  const ask = async (url: string, init: RequestInit = {}) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(url, { redirect: "manual", ...init, headers: { cookie, ...init.headers } });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";"), at = pair!.indexOf("=");
      if (line.includes("Max-Age=0;")) jar.delete(pair!.slice(0, at));
      else jar.set(pair!.slice(0, at), pair!.slice(at + 1));
    }
    return res;
  };
  const next = (res: Response) => res.headers.get("location")!;
  /** As far as the address that Google sends the browser back to. */
  const pick = async (desk: string, person: string, to = "/") => {
    const page = next(await ask(`${desk}/auth/start?to=${encodeURIComponent(to)}`));
    return next(await fetch(`${page.replace("/pick?", "/allow?")}&person=${person}`, { redirect: "manual" }));
  };
  return { jar, ask, pick, signIn: async (desk: string, person: string, to?: string) => ask(await pick(desk, person, to)) };
}

test("one signs in, is known, and is unknown again after signing out", async () => {
  const desk = await open(), ann = browser();
  const back = await ann.signIn(desk, "ann", "/?symbol=AAPL");
  assert.equal(back.headers.get("location"), "/?symbol=AAPL");
  const cookie = back.headers.getSetCookie().find((c) => c.startsWith("__Host-session="))!;
  for (const part of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) assert.ok(cookie.includes(part), part);
  const me = await (await ann.ask(`${desk}/auth/me`)).json() as { id: number; name: string };
  assert.equal(me.name, "Ann");
  assert.ok(me.id > 0 && me.id !== 1001);
  assert.equal((await ann.ask(`${desk}/api/measures`)).status, 200);

  const kept = JSON.stringify([db.prepare("SELECT * FROM people").all(), db.prepare("SELECT * FROM sessions").all()]);
  assert.doesNotMatch(kept, /example\.com/i);
  assert.ok(!kept.includes(ann.jar.get("__Host-session")!));

  const old = ann.jar.get("__Host-session")!;
  assert.equal((await ann.ask(`${desk}/auth/out`, { method: "POST" })).status, 403);
  assert.equal((await ann.ask(`${desk}/auth/out`, { method: "POST", headers: { origin: desk } })).status, 204);
  assert.equal((await fetch(`${desk}/api/measures`, { headers: { cookie: `__Host-session=${old}` } })).status, 401);
});

test("under \"invited\" nothing but the sign-in page answers without a session", async () => {
  const desk = await open();
  assert.ok(NAMES.length > 15);
  // Each name as another visitor, as one may not ask that much.
  for (const [i, name] of NAMES.entries()) for (const path of [name, `${name}/AAPL`, `${name}/1?day=2026-03-13`]) {
    for (const method of ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"]) {
      const res = await fetch(`${desk}/api/${path}`, { method, headers: { origin: desk, "x-forwarded-for": `192.0.2.${i}` } });
      assert.equal(res.status, 401, `${method} ${path}`);
      await res.arrayBuffer();
    }
  }
  for (const path of ["/", "/main.js", "/index.html", "/help.html", "/main.js.map", "/%61pi/ratings", "//api/ratings", "/x\"><script>"]) {
    const res = await fetch(desk + path), text = await res.text();
    assert.equal(res.status, 401, path);
    assert.match(text, /Sign in with Google/);
    assert.equal(text.split("<script").length, 2, "only the page's own");
    assert.equal(res.headers.get("cache-control"), "no-store");
  }
  assert.match(await (await fetch(`${desk}/ratings?day=2026-03-13`)).text(), /href="\/auth\/start\?to=%2Fratings%3Fday%3D2026-03-13"/);
  assert.match(await (await fetch(`${desk}/privacy.html`)).text(), /What is kept of you/);
});

test("who isn't invited, or whose address Google hasn't checked, stays out and isn't kept", async () => {
  const desk = await open(), before = db.prepare("SELECT count(*) n FROM people").get()!.n;
  for (const person of ["ben", "carl"]) {
    const one = browser(), res = await one.signIn(desk, person);
    assert.equal(res.status, 403);
    assert.match(await res.text(), /This account isn't invited\./);
    assert.equal(one.jar.size, 0);
  }
  assert.equal(db.prepare("SELECT count(*) n FROM people").get()!.n, before);
});

test("a sign-in counts only in the browser that began it, and once", async () => {
  const desk = await open(), ann = browser();
  const address = await ann.pick(desk, "ann");
  assert.equal((await browser().ask(address)).status, 400);
  const other = browser();
  await other.ask(`${desk}/auth/start`);
  assert.equal((await other.ask(address)).status, 400);
  assert.equal(other.jar.size, 0);
  assert.equal((await ann.ask(address)).status, 303);
  assert.equal((await ann.ask(address)).status, 400);
});

test("a token that isn't meant for this sign-in is refused", async () => {
  const desk = await open();
  for (const wrong of [{ nonce: "another" }, { aud: "another-app" }, { iss: "https://example.com" }, { exp: 1 }]) {
    claims = (given) => ({ ...given, ...wrong });
    const res = await browser().signIn(desk, "ann");
    assert.equal(res.status, 400, JSON.stringify(wrong));
  }
  claims = (given) => given;
});

test("signing in leads nowhere outside, whatever it's asked", async () => {
  const desk = await open();
  for (const to of ["//example.com", "/\\example.com", "https://example.com", "/\t/example.com", "javascript:alert(1)", ""]) {
    assert.equal((await browser().signIn(desk, "ann", to)).headers.get("location"), "/", to);
  }
});

test("under \"anyone\" a visitor looks but has nothing of their own", async () => {
  const desk = await open({ WHO: "anyone", INVITED: "" });
  assert.equal((await fetch(`${desk}/api/measures`)).status, 200);
  const [list, ...others] = await (await fetch(`${desk}/api/watch`)).json() as { name: string; symbols: string[] }[];
  assert.deepEqual([list!.name, list!.symbols.length, others.length], ["Watchlist", 12, 0]);
  assert.equal((await fetch(`${desk}/api/own`)).status, 401);
  assert.equal((await fetch(`${desk}/auth/forget`, { method: "POST", headers: { origin: desk } })).status, 401);
  assert.deepEqual(await (await fetch(`${desk}/auth/me`)).json(), { signIn: true, id: null, name: null });
  assert.equal((await browser().signIn(desk, "ben")).status, 303);
});

test("a change from another site, or from nowhere, is refused", async () => {
  const desk = await open({ WHO: "anyone", INVITED: "" });
  const change = (headers: Record<string, string>) => fetch(`${desk}/api/watch?name=x`, { method: "PUT", headers }).then((r) => r.status);
  assert.equal(await change({}), 403);
  assert.equal(await change({ origin: "https://example.com" }), 403);
  assert.equal(await change({ origin: "null" }), 403);
  assert.equal(await change({ origin: desk }), 401);
});

test("a changed list of the invited, and time, end a session", async () => {
  const desk = await open(), ann = browser();
  await ann.signIn(desk, "ann");
  const token = ann.jar.get("__Host-session")!, { rule } = db.prepare("SELECT rule FROM sessions ORDER BY rowid DESC").get()!;
  assert.equal(personOf(db, token, String(rule))?.name, "Ann");
  assert.equal(personOf(db, token, "another"), null);
  assert.equal(personOf(db, token, String(rule), Date.now() + SESSION_DAYS * 86_400_000), null);
});

/** Asks with headers that `fetch` doesn't let one set. */
const ask = (at: string, headers: Record<string, string>) => new Promise<number>((done, fail) =>
  request(`${at}/api/measures`, { headers }, (res) => { res.resume(); done(res.statusCode!); }).on("error", fail).end());

test("without settings the app answers this machine only, and nothing from a proxy", async () => {
  const home = await run(makeServer(null, "127.0.0.1")), { port } = new URL(home);
  assert.equal(await ask(home, {}), 200);
  assert.equal(await ask(home, { host: `127.0.0.1:${port}` }), 200);
  assert.equal(await ask(home, { host: "desk.example.com" }), 403);
  for (const name of ["x-forwarded-for", "x-forwarded-proto", "forwarded", "x-real-ip"]) assert.equal(await ask(home, { [name]: "1" }), 403, name);
  assert.deepEqual(await (await fetch(`${home}/auth/me`)).json(), { signIn: false, id: null, name: null });
  assert.equal((await fetch(`${home}/api/watch`)).status, 200);
  assert.equal((await fetch(`${home}/api/watch?name=x`, { method: "PUT", headers: { origin: "https://example.com" } })).status, 403);

  // Opened to the home network on purpose: any name, but still no proxy.
  const shared = await run(makeServer(null, "0.0.0.0"));
  assert.equal(await ask(shared, { host: "192.168.1.5:4600" }), 200);
  assert.equal(await ask(shared, { "x-forwarded-for": "1" }), 403);
});
