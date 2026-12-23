// The owner's own list of whom to let in: who gets in by it, what they never become, and what ends with their entry.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { makeApp, type Env } from "../src/functions/app.ts";
import { invitedIn, MOST_INVITED } from "../src/functions/invited.ts";
import { sessionsIn } from "../src/functions/sessions.ts";
import { makeTimed } from "../src/functions/timed.ts";
import { testD1 } from "./d1.ts";
import { fakeGoogle, listen } from "./google.ts";

const DESK = "http://localhost:4600";
let claims: Record<string, unknown> = {};
const google = fakeGoogle({ change: (given) => ({ ...given, ...claims }) });
after(() => { google.closeAllConnections(); google.close(); });
const issuer = await listen(google);

function open(settings: Partial<Env> = {}, db = testD1()) {
  const env: Env = {
    DB: db.d1, PAST: testD1({ folder: "migrations-past" }).d1, ASSETS: { fetch: async () => new Response(null, { status: 404 }) }, NIGHT: { fetch: async () => new Response("prices") },
    GOOGLE_CLIENT_ID: "desk", GOOGLE_CLIENT_SECRET: "trial", ADDRESS: DESK, GOOGLE_STAND_IN: issuer, INVITED: "ann@example.com", ...settings,
  };
  const { app, bySession, byTicket } = makeApp(env);
  app.get("/mine", bySession, (c) => c.text("lists"));
  app.get("/file", byTicket, (c) => c.text("prices"));

  function browser() {
    const jar = new Map<string, string>();
    const ask = async (path: string, form?: Record<string, string>, origin = DESK) => {
      const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
      const res = await app.request(new URL(path, DESK).href, { headers: { cookie, ...(form && { origin }) }, ...(form && { method: "POST", body: new URLSearchParams(form) }) });
      for (const line of res.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
        jar.set(name!, value!);
      }
      return res;
    };
    /** Comes back from Google, and what then happens only once `between` is done. */
    async function signIn(email: string, { more = {}, between = async () => {} }: { more?: Record<string, unknown>; between?: () => Promise<void> } = {}) {
      claims = { sub: Buffer.from(email.toLowerCase()).toString("hex"), name: "Somebody", email, email_verified: true, ...more };
      const at = (await ask("/auth/start")).headers.get("location")!;
      const back = (await fetch(`${at.replace("/pick?", "/allow?")}&person=ann`, { redirect: "manual" })).headers.get("location")!;
      await between();
      return (await ask(back)).headers.get("location");
    }
    return { jar, ask, signIn, mine: async () => (await ask("/mine")).status, isOwner: async () => (await (await ask("/auth/me")).json() as { isOwner?: boolean }).isOwner ?? false };
  }
  const all = (sql: string) => db.sqlite.prepare(sql).all().map((r) => Object.values(r).join(" "));
  return { env, db, browser, all };
}
const OUTSIDE = "/?sign-in=notInvited";

/** With the owner signed in, and Ben invited. */
async function withBen() {
  const desk = open(), ann = desk.browser();
  assert.equal(await ann.signIn("ann@example.com"), "/");
  assert.equal((await ann.ask("/invited/add", { address: " Ben.Cole@Example.com ", name: "Ben from work" })).status, 303);
  return { ...desk, ann, entry: desk.all("SELECT hash FROM invited")[0]! };
}

test("whoever is on the list gets in, with Google's word for the very address, and nobody else", async () => {
  const { browser, all } = await withBen();
  for (const email of ["bencole@example.com", "ben.cole+desk@example.com", "ben.cole@example.co", "carl@example.com", ""]) assert.equal(await browser().signIn(email), OUTSIDE, email);
  for (const email_verified of [false, "true", undefined]) assert.equal(await browser().signIn("ben.cole@example.com", { more: { email_verified } }), OUTSIDE);
  assert.equal(all("SELECT id FROM people").length, 1);
  const ben = browser();
  assert.equal(await ben.signIn("BEN.cole@example.com"), "/");
  assert.equal(await ben.mine(), 200);
});

test("no address is kept, and its mark is another one under another secret", async () => {
  const { db, all, ann } = await withBen();
  const kept = all("SELECT name FROM sqlite_master WHERE type = 'table'").flatMap((t) => all(`SELECT * FROM "${t}"`)).join("\n");
  assert.match(kept, /Ben from work/);
  assert.doesNotMatch(kept, /@example|ben\.cole/i);
  const under = (secret: string) => invitedIn(db.d1, { secret, invited: new Set() }, "rule");
  assert.ok(await under("trial").entryOf("Ben.Cole@example.com"));
  assert.equal(await under("another").entryOf("ben.cole@example.com"), null);
  assert.deepEqual([(await under("trial").all())[0]!.works, (await under("another").all())[0]!.works], [true, false]);
  assert.doesNotMatch(await (await ann.ask("/invited")).text(), /no longer works/);
  all("UPDATE invited SET key = 'another'");
  assert.match(await (await ann.ask("/invited")).text(), /no longer works: remove it and invite them again/);
});

test("removing an entry ends its sessions and messages at once, and nobody else's", async () => {
  const { env, browser, all, ann, entry } = await withBen(), ben = browser(), phone = browser(), carl = browser();
  await ann.ask("/invited/add", { address: "carl@example.com", name: "Carl" });
  await ben.signIn("ben.cole@example.com");
  await phone.signIn("ben.cole@example.com");
  await carl.signIn("carl@example.com");
  await ben.ask("/file");
  all("INSERT INTO push_devices SELECT hash, person, hash, '', '' FROM sessions");
  all("INSERT INTO push_waiting (session, person, text, met) SELECT hash, person, '', 0 FROM sessions");
  assert.equal((await ann.ask("/invited/remove", { entry })).status, 303);
  assert.deepEqual([await ben.mine(), await phone.mine(), await carl.mine(), await ann.mine()], [401, 401, 200, 200]);
  assert.deepEqual(["sessions", "push_devices", "push_waiting"].map((t) => all(`SELECT * FROM ${t}`).length), [2, 2, 2]);
  // By the ticket for some minutes yet, as the page says.
  assert.equal((await ben.ask("/file")).status, 200);
  assert.equal(await ben.signIn("ben.cole@example.com"), OUTSIDE);
  // What they kept is there again after another invitation, but no old session.
  assert.equal(all("SELECT id FROM people").length, 3);
  await ann.ask("/invited/add", { address: "ben.cole@example.com", name: "Ben" });
  assert.equal(await phone.mine(), 401);
  assert.equal(await ben.signIn("ben.cole@example.com"), "/");
  assert.equal(all("SELECT id FROM people").length, 3);
  // The daily clearing keeps those that count.
  await makeTimed().daily(env);
  assert.deepEqual([await ben.mine(), await carl.mine(), await ann.mine()], [200, 200, 200]);
});

test("a sign-in under way, or a session left over, is worth nothing without its entry", async () => {
  const { env, browser, all, ann, entry } = await withBen(), late = browser(), ben = browser();
  assert.equal(await late.signIn("ben.cole@example.com", { between: async () => { await ann.ask("/invited/remove", { entry }); } }), OUTSIDE);
  // Gone after the list was asked, and before the session is written.
  const { d1 } = testD1(), sessions = sessionsIn(d1, "rule");
  assert.equal(await sessions.find(await sessions.begin({ google: "2", name: "Ben", entry: "gone" }, "")), null);
  await ann.ask("/invited/add", { address: "ben.cole@example.com", name: "Ben" });
  await ben.signIn("ben.cole@example.com");
  all("DELETE FROM invited");
  assert.equal(await ben.mine(), 401);
  await makeTimed().daily(env);
  assert.deepEqual([all("SELECT hash FROM sessions").length, await ann.mine()], [1, 200]);
});

test("nobody from the list becomes the owner, also once the owner's account is deleted", async () => {
  const { browser, all, ann } = await withBen(), ben = browser();
  await ben.signIn("ben.cole@example.com");
  assert.deepEqual([await ann.isOwner(), await ben.isOwner()], [true, false]);
  const [id] = all("SELECT person FROM owner");
  all(`DELETE FROM owner WHERE person = '${id}'`);
  await ben.signIn("ben.cole@example.com");
  assert.deepEqual([all("SELECT * FROM owner").length, await ben.isOwner()], [0, false]);
  await ann.signIn("ann@example.com");
  assert.equal(await ann.isOwner(), true);
});

test("for everybody else the page doesn't exist, and nothing can be changed", async () => {
  const { browser, all, ann, entry } = await withBen(), ben = browser(), visitor = browser();
  await ben.signIn("ben.cole@example.com");
  const answer = async (res: Response) => [res.status, await res.text(), [...res.headers]];
  const none = await answer(await visitor.ask("/no-such-page")), noPost = await answer(await visitor.ask("/no-such-page", {}));
  assert.deepEqual([none[0], noPost[0]], [404, 404]);
  for (const one of [ben, visitor]) {
    assert.deepEqual(await answer(await one.ask("/invited")), none);
    assert.deepEqual(await answer(await one.ask("/invited/add", { address: "carl@example.com", name: "Carl" })), noPost);
    assert.deepEqual(await answer(await one.ask("/invited/remove", { entry })), noPost);
  }
  for (const origin of ["https://example.com", "null", ""]) assert.equal((await ann.ask("/invited/remove", { entry }, origin)).status, 403);
  assert.equal(all("SELECT hash FROM invited").length, 1);
});

test("what's typed in is looked at, and shown again as text", async () => {
  const { ann, all } = await withBen();
  const added = async (address: string, name: string) => { const res = await ann.ask("/invited/add", { address, name }); return res.status === 303 ? "" : /role="alert"><b>([^<]*)/.exec(await res.text())![1]!; };
  for (const address of ["", "ben", "ben@", "@example.com", "ben@example", "a b@example.com", "ben@example.com,carl@example.com", "bеn@example.com"]) assert.match(await added(address, "Ben"), /isn&#39;t an e-mail address/, address);
  for (const name of ["", " ", "carl@example.com", "x".repeat(41)]) assert.match(await added("carl@example.com", name), /Type a name/, name);
  assert.match(await added("ANN@example.com", "Me"), /invited already/);
  const page = await (await ann.ask("/invited/add", { address: "\"><script>", name: "<b>Eve</b>" })).text();
  assert.ok(!page.includes("<script>") && !page.includes("<b>Eve"));
  // The same person again gets the new name.
  assert.equal(await added("ben.cole@example.com", "Ben C."), "");
  assert.deepEqual(all("SELECT name FROM invited"), ["Ben C."]);
  for (let i = 1; i < MOST_INVITED; i++) assert.equal(await added(`p${i}@example.com`, `P${i}`), "");
  assert.match(await added("one.more@example.com", "More"), /list is full/);
  assert.equal(await added("ben.cole@example.com", "Ben"), "");
});

test("a mark isn't what any other key of the app makes of the address", async () => {
  const { d1, sqlite } = testD1(), list = invitedIn(d1, { secret: "trial", invited: new Set() }, "rule");
  await list.add("ben@example.com", "Ben");
  const { createHmac } = await import("node:crypto");
  assert.notEqual(sqlite.prepare("SELECT hash FROM invited").get()!.hash, createHmac("sha256", "trial").update("ben@example.com").digest("base64url"));
  assert.equal((await list.all())[0]!.works, true);
});
