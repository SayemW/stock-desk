// Signing in at the host: the functions as they run there, over a stand-in for the database and for Google.
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, test } from "node:test";
import { SignJWT } from "jose";
import { makeApp, type Env } from "../src/functions/app.ts";
import { DAY_CALLS, DAY_STOCKS, DAY_THINGS, makeLimits, MOST_STOCKS, pastDays } from "../src/functions/limits.ts";
import { sessionsIn, SESSION_DAYS } from "../src/functions/sessions.ts";
import { makeTickets, TICKET_SECONDS } from "../src/functions/ticket.ts";
import { testD1, wholeTables } from "./d1.ts";
import { fakeGoogle, listen } from "./google.ts";

const servers: Server[] = [];
after(() => servers.forEach((s) => { s.closeAllConnections(); s.close(); }));
let claims: (given: Record<string, unknown>) => Record<string, unknown> = (given) => given;
const google = fakeGoogle({ change: (given) => claims(given) });
servers.push(google);
const issuer = await listen(google);

const DESK = "http://localhost:4600";
const OWN = { origin: DESK };

const PAGES: Record<string, string> = { "/index.html": "the app", "/sign-in.html": "please sign in" };

/** The app with a file, `/file`, and something of one's own, `/mine`. */
function open(settings: Partial<Env> = {}) {
  const asked: string[] = [], { d1, sqlite } = testD1({ asked });
  const { app, bySession, byTicket } = makeApp({ DB: d1, PAST: testD1({ folder: "migrations-past" }).d1, ASSETS: { fetch: async (address) => new Response(PAGES[new URL(address).pathname] ?? null, { status: new URL(address).pathname in PAGES ? 200 : 404 }) }, NIGHT: { fetch: async () => new Response("prices") }, GOOGLE_CLIENT_ID: "desk", GOOGLE_CLIENT_SECRET: "trial", ADDRESS: DESK, GOOGLE_STAND_IN: issuer, WHO: "anyone", ...settings });
  app.get("/file", byTicket, () => new Response("prices", { headers: { "cache-control": "private" } }));
  app.get("/careless", byTicket, () => new Response("prices", { headers: { "cache-control": "public, max-age=60" } }));
  app.on(["GET", "PUT"], "/mine", bySession, (c) => c.text(c.get("person")));

  /** A browser as far as signing in needs one. */
  function browser() {
    const jar = new Map<string, string>();
    const ask = async (path: string, init: RequestInit = {}) => {
      const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
      const res = await app.request(new URL(path, DESK).href, { ...init, headers: { cookie, ...init.headers } });
      for (const line of res.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
        assert.match(line, /; Path=\/; HttpOnly; Secure; SameSite=Lax$|; Path=\/;.* HttpOnly; Secure; SameSite=Lax/);
        if (/Max-Age=0\b/.test(line)) jar.delete(name!);
        else jar.set(name!, value!);
      }
      return res;
    };
    const to = (res: Response) => res.headers.get("location")!;
    const pick = async (person: string, place = "/") => {
      const page = to(await ask(`/auth/start?to=${encodeURIComponent(place)}`));
      return to(await fetch(`${page.replace("/pick?", "/allow?")}&person=${person}`, { redirect: "manual" }));
    };
    return { jar, ask, pick, signIn: async (person: string, place?: string) => ask(await pick(person, place)) };
  }
  const count = () => ["people", "sessions"].map((t) => Number(sqlite.prepare(`SELECT count(*) n FROM ${t}`).get()!.n));
  return { app, d1, sqlite, asked, browser, count };
}
type Browser = ReturnType<ReturnType<typeof open>["browser"]>;
const me = async (one: Browser) => await (await one.ask("/auth/me")).json() as { id: string | null; name: string | null };
const change = (one: Browser, path: string, person: string, method = "POST") => one.ask(path, { method, headers: { ...OWN, "x-person": person } });

test("one signs in, is known, and is unknown again after signing out", async () => {
  const { browser, sqlite, count } = open(), ann = browser();
  const back = await ann.signIn("ann", "/?symbol=AAPL");
  assert.equal(back.headers.get("location"), "/?symbol=AAPL");
  const { id, ...rest } = await me(ann);
  assert.deepEqual(rest, { signIn: true, name: "Ann" });
  assert.match(id!, /^[\da-f-]{36}$/);
  assert.equal(await (await ann.ask("/mine")).text(), id);

  const kept = JSON.stringify([sqlite.prepare("SELECT * FROM people").all(), sqlite.prepare("SELECT * FROM sessions").all()]);
  assert.doesNotMatch(kept, /example\.com/i);
  assert.ok(!kept.includes(ann.jar.get("__Host-session")!));

  const old = `__Host-session=${ann.jar.get("__Host-session")}`;
  assert.equal((await change(ann, "/auth/out", id!)).status, 204);
  assert.deepEqual([ann.jar.size, count()], [0, [1, 0]]);
  assert.equal((await browser().ask("/mine", { headers: { cookie: old } })).status, 401);

  // The same person has the same id again, and one session in each browser.
  await ann.signIn("ann");
  await ann.signIn("ann");
  await browser().signIn("ann");
  assert.deepEqual([(await me(ann)).id, count()], [id, [1, 2]]);
});

test("a ticket opens files without the database, until it runs out", async () => {
  const { browser, asked } = open(), ann = browser();
  assert.equal((await ann.ask("/file")).status, 401);
  assert.equal(await (await ann.ask("/")).text(), "please sign in");
  await ann.signIn("ann");
  assert.equal(await (await ann.ask("/")).text(), "the app");
  const first = await ann.ask("/file");
  assert.deepEqual([await first.text(), first.headers.get("cache-control")], ["prices", "private"]);
  assert.equal((await ann.ask("/careless")).headers.get("cache-control"), "private, no-cache");
  assert.ok(ann.jar.has("__Host-ticket"));
  asked.length = 0;
  // Now and then a call is written down for the day's limit.
  const questions = () => asked.filter((sql) => !sql.startsWith("INSERT INTO days"));
  assert.equal((await ann.ask("/file")).headers.getSetCookie().length, 0);
  assert.equal(questions().length, 0);

  // It opens files only, and never what is one's own.
  assert.equal((await browser().ask("/mine", { headers: { cookie: `__Host-ticket=${ann.jar.get("__Host-ticket")}` } })).status, 401);
  ann.jar.set("__Host-ticket", "x");
  assert.equal((await ann.ask("/file")).status, 200);
  assert.equal(questions().length, 2);
});

test("a ticket that has ended, was changed, or is from elsewhere is none", async () => {
  const tickets = makeTickets("trial"), now = new Date("2026-12-22T12:00:00Z"), later = (s: number) => new Date(now.getTime() + s * 1000);
  const ticket = await tickets.make("7", now), [head, , mark] = ticket.split(".");
  assert.equal(await tickets.read(ticket, later(TICKET_SECONDS - 1)), "7");
  const text = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const end = later(60).getTime() / 1000, foreign = new SignJWT().setProtectedHeader({ alg: "HS256" }).setSubject("7").setAudience("files").setExpirationTime(end);
  const wrong = {
    ended: await tickets.read(ticket, later(TICKET_SECONDS)),
    changed: await tickets.read([head, text({ sub: "8", aud: "files", exp: end }), mark].join("."), now),
    unsigned: await tickets.read(`${text({ alg: "none" })}.${text({ sub: "7", aud: "files", exp: end })}.`, now),
    "with the secret itself": await tickets.read(await foreign.sign(new TextEncoder().encode("trial".padEnd(32, "x"))), now),
    "of another app": await tickets.read(await makeTickets("another").make("7", now), now),
    empty: await tickets.read("", now),
  };
  for (const [what, found] of Object.entries(wrong)) assert.equal(found, null, what);
});

test("another tab's person, another site, and nobody's word are refused", async () => {
  const { browser } = open(), ann = browser();
  await ann.signIn("ann");
  const id = (await me(ann)).id!;
  assert.equal((await change(ann, "/mine", id, "PUT")).status, 200);
  assert.equal((await change(ann, "/mine", "2", "PUT")).status, 412);
  assert.equal((await change(ann, "/auth/forget", "2")).status, 412);
  assert.equal((await ann.ask("/mine", { headers: { "x-person": "2" } })).status, 412);
  assert.equal((await ann.ask("/mine", { method: "PUT", headers: OWN })).status, 400);
  const sites: Record<string, string>[] = [{}, { origin: "null" }, { origin: "https://example.com" }, { ...OWN, "sec-fetch-site": "cross-site" }];
  for (const headers of sites) {
    for (const path of ["/mine", "/auth/out", "/auth/forget"]) assert.equal((await ann.ask(path, { method: "POST", headers: { "x-person": id, ...headers } })).status, 403);
  }
  assert.equal((await me(ann)).id, id);
});

test("a sign-in counts only in the browser that began it, and once", async () => {
  const { browser, count } = open(), ann = browser(), other = browser();
  const address = await ann.pick("ann");
  assert.equal((await browser().ask(address)).headers.get("location"), "/?sign-in=failed");
  await other.ask("/auth/start");
  assert.equal((await other.ask(address)).headers.get("location"), "/?sign-in=failed");
  assert.equal(other.jar.size, 0);
  assert.equal((await ann.ask(address)).headers.get("location"), "/");
  assert.equal((await ann.ask(address)).headers.get("location"), "/?sign-in=failed");
  assert.equal((await ann.ask("/auth/back?error=access_denied")).headers.get("location"), "/?sign-in=failed");
  await other.ask("/auth/start");
  assert.equal((await other.ask("/auth/back?error=access_denied")).headers.get("location"), "/?sign-in=cancelled");
  assert.deepEqual(count(), [1, 1]);
});

test("a token that isn't meant for this sign-in is refused, and nothing leads outside", async () => {
  const { browser, count } = open();
  for (const wrong of [{ nonce: "another" }, { aud: "another-app" }, { iss: "https://example.com" }, { exp: 1 }]) {
    claims = (given) => ({ ...given, ...wrong });
    assert.equal((await browser().signIn("ann")).headers.get("location"), "/?sign-in=failed", JSON.stringify(wrong));
  }
  claims = (given) => given;
  assert.deepEqual(count(), [0, 0]);
  for (const to of ["//example.com", "/\\example.com", "https://example.com", "/\t/example.com", "javascript:alert(1)", ""]) {
    assert.equal((await browser().signIn("ann", to)).headers.get("location"), "/", to);
  }
});

test("the e-mail address is asked for only to compare it with a list", async () => {
  const scope = async (settings?: Partial<Env>) => new URL((await open(settings).browser().ask("/auth/start")).headers.get("location")!).searchParams.get("scope");
  assert.equal(await scope(), "openid profile");
  const invited = { WHO: "invited", INVITED: "ann@example.com" };
  assert.equal(await scope(invited), "openid email profile");
  const { browser, count } = open(invited);
  for (const person of ["ben", "carl"]) assert.equal((await browser().signIn(person)).headers.get("location"), "/?sign-in=notInvited");
  assert.deepEqual(count(), [0, 0]);
  assert.equal((await browser().signIn("ann")).headers.get("location"), "/");
});

test("time and a changed list end a session", async () => {
  const { d1 } = open(), at = Date.parse("2026-12-22"), end = at + SESSION_DAYS * 86_400_000;
  const token = await sessionsIn(d1, "one", {}, () => at).begin({ google: "5", name: "Eve" }, "");
  assert.equal((await sessionsIn(d1, "one", {}, () => end - 1).find(token))?.name, "Eve");
  assert.equal(await sessionsIn(d1, "one", {}, () => end).find(token), null);
  assert.equal(await sessionsIn(d1, "two", {}, () => at).find(token), null);
});

test("the app marks its owner while one address is invited, and the mark goes with the account", async () => {
  const alone = open({ WHO: "invited", INVITED: "ann@example.com" }), ann = alone.browser();
  const owners = ({ sqlite }: Pick<typeof alone, "sqlite">) => sqlite.prepare("SELECT person FROM owner").all().map((r) => r.person);
  await ann.signIn("ann");
  const { id } = await me(ann);
  assert.deepEqual(owners(alone), [id]);
  await change(ann, "/auth/forget", id!);
  assert.deepEqual(owners(alone), []);
  const all = open();
  await all.browser().signIn("ann");
  assert.deepEqual(owners(all), []);
});

test("the owner alone opens the numbers; for others the page doesn't exist", async () => {
  const alone = open({ WHO: "invited", INVITED: "ann@example.com" }), ann = alone.browser();
  await ann.signIn("ann");
  await ann.ask("/file");
  const page = await ann.ask("/numbers");
  assert.deepEqual([page.status, page.headers.get("cache-control")], [200, "no-store"]);
  assert.match(await page.text(), /Signed up in total<\/td><td>1<[^]*Active today<\/td><td>1</);
  assert.equal((await (await ann.ask("/auth/me")).json() as { isOwner?: boolean }).isOwner, true);

  const later = open({ DB: alone.d1 }), ben = later.browser(), visitor = later.browser();
  await ben.signIn("ben");
  const answer = async (res: Response) => [res.status, await res.text(), [...res.headers]];
  const none = await answer(await visitor.ask("/no-such-page"));
  assert.equal(none[0], 404);
  for (const one of [ben, visitor]) assert.deepEqual(await answer(await one.ask("/numbers")), none);
  assert.ok(!("isOwner" in await me(ben)));
});

test("deleting an account takes everything of that person, in all browsers, and nothing of others", async () => {
  const { browser, count, d1, sqlite } = open(), ann = browser(), phone = browser(), ben = browser();
  await ann.signIn("ann");
  await phone.signIn("ann");
  await ben.signIn("ben");
  const [mine, other] = [(await me(ann)).id!, (await me(ben)).id];
  assert.equal((await change(ann, "/auth/forget", mine)).status, 204);
  assert.deepEqual([ann.jar.size, (await me(phone)).id, (await me(ben)).id, count()], [0, null, other, [1, 1]]);
  await ann.signIn("ann");
  const { id } = await me(ann);
  assert.notEqual(id, mine);

  // If one part fails, nothing is gone.
  await assert.rejects(sessionsIn(d1, "", { forgetting: [(db, person) => [db.prepare("DELETE FROM people WHERE id = ?").bind(person), db.prepare("INSERT INTO people (google) VALUES (1)")]] }).forget(id!));
  assert.equal(sqlite.prepare("SELECT count(*) n FROM people WHERE id = ?").get(id)!.n, 1);
});

/** The host's counter of calls: `most` of each key. */
function counter(most: number) {
  const seen = new Map<string, number>();
  return { seen, async limit({ key }: { key: string }) {
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return { success: seen.get(key)! <= most };
  } };
}
const thrown = async (doing: Promise<unknown>) => {
  const { res } = await doing.then(() => { throw new Error("Nothing was refused"); }, (e: unknown) => e as { res: Response });
  return { status: res.status, retry: Number(res.headers.get("retry-after")), error: (await res.json() as { error: string }).error };
};

test("too many calls in a minute are refused, a person's by the person and a visitor's by the address", async () => {
  const LIMITER = counter(3), { browser } = open({ LIMITER }), ann = browser(), from = (ip: string) => ({ headers: { "cf-connecting-ip": ip, "x-forwarded-for": String(Math.random()) } });
  const visits = await Promise.all([1, 2, 3, 4].map(() => browser().ask("/mine", from("192.0.2.1"))));
  assert.deepEqual(visits.map((r) => r.status), [401, 401, 401, 429]);
  assert.equal(visits[3]!.headers.get("retry-after"), "60");
  assert.equal((await browser().ask("/auth/start", from("192.0.2.1"))).status, 429);
  assert.equal((await browser().ask("/auth/me", from("192.0.2.2"))).status, 200);

  LIMITER.seen.clear();
  await ann.signIn("ann");
  // Wherever she calls from.
  const files = [1, 2, 3, 4].map((i) => () => ann.ask("/file", from(`198.51.100.${i}`)));
  const statuses: number[] = [];
  for (const file of files) statuses.push((await file()).status);
  assert.deepEqual(statuses, [200, 200, 200, 429]);
});

test("a day used up ends files and own things, but not signing out or deleting, until midnight UTC", async () => {
  const { browser, sqlite } = open(), ann = browser(), ben = browser();
  await ann.signIn("ann");
  await ben.signIn("ben");
  await ann.ask("/file");
  const id = (await me(ann)).id!, today = new Date().toISOString().slice(0, 10);
  sqlite.prepare("INSERT INTO days (day, person, calls) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET calls = excluded.calls").run(today, id, DAY_CALLS);
  // The ticket she has still counts.
  assert.equal((await ann.ask("/file")).status, 200);
  ann.jar.delete("__Host-ticket");
  assert.deepEqual([(await ann.ask("/file")).status, (await ann.ask("/mine")).status, (await ben.ask("/file")).status], [429, 429, 200]);
  // The page itself still opens, or she couldn't get to signing out.
  assert.equal(await (await ann.ask("/")).text(), "the app");
  assert.equal((await change(ann, "/auth/out", id)).status, 204);
  await ann.signIn("ann");
  assert.equal((await change(ann, "/auth/forget", id)).status, 204);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM days WHERE person = ?").get(id)!.n, 0);
});

const addPeople = (sqlite: ReturnType<typeof testD1>["sqlite"], ...ids: string[]) => ids.forEach((id) => sqlite.prepare("INSERT INTO people VALUES (?, ?, '')").run(id, `google ${id}`));

test("a ticket that outlives the account leaves nothing behind", async () => {
  const { d1, sqlite } = testD1(), limits = makeLimits(d1, undefined, { random: () => 0 });
  await limits.person("gone");
  assert.equal((await thrown(limits.stocks("gone", ["AAPL"]))).status, 401);
  assert.equal((await thrown(limits.things("gone", 3))).status, 401);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM days").get()!.n, 0);
});

test("one call in twenty is written down, as twenty", async () => {
  const { d1, sqlite } = testD1();
  addPeople(sqlite, "1");
  let next = 0;
  const limits = makeLimits(d1, undefined, { random: () => (next++ % 20) / 20 });
  for (let i = 0; i < 100; i++) await limits.person("1");
  assert.deepEqual({ ...sqlite.prepare("SELECT calls, stocks FROM days").get() }, { calls: 100, stocks: 0 });
});

test("a person opens so many different stocks a day, each as often as they like", async () => {
  const { d1, sqlite } = testD1(), evening = Date.parse("2026-12-22T23:00:00Z");
  addPeople(sqlite, "1", "2");
  const at = (now: number) => makeLimits(d1, undefined, { now: () => now }), limits = at(evening);
  const all = Array.from({ length: DAY_STOCKS }, (_, i) => `S${i}`);
  await limits.stocks("1", ["S0"]);
  for (let i = 0; i < DAY_STOCKS; i += MOST_STOCKS) await limits.stocks("1", all.slice(i, i + MOST_STOCKS));
  const written = () => Number(sqlite.prepare("SELECT total_changes() n").get()!.n), before = written();
  await limits.stocks("1", ["S7", "S8", "S7"]);
  assert.equal(written(), before, "what counts already is no write");
  // One too many, and none of that request counts.
  const refused = await thrown(limits.stocks("1", ["S7", "S"]));
  assert.deepEqual([refused.status, refused.retry], [429, 3600]);
  assert.match(refused.error, /1000 different stocks/);
  for (const text of ["AAPL MSFT NVDA", " AAPL", "aapl", "", "A".repeat(16), "%"]) assert.equal((await thrown(limits.stocks("2", ["A", text]))).status, 400, text);
  for (const list of [[], all.slice(0, MOST_STOCKS + 1)]) assert.equal((await thrown(limits.stocks("2", list))).status, 400);
  await limits.stocks("2", ["S"]);
  assert.equal(sqlite.prepare("SELECT stocks FROM days WHERE person = '1'").get()!.stocks, DAY_STOCKS);
  await at(evening + 3_600_000).stocks("1", ["S"]);
  await d1.batch([pastDays(d1, evening + 3_600_000)]);
  assert.deepEqual(sqlite.prepare("SELECT day, person, symbols FROM days").all().map((r) => ({ ...r })), [{ day: "2026-12-23", person: "1", symbols: " S " }]);
});

test("a person changes so many things a day in requests that take many", async () => {
  const { d1, sqlite } = testD1(), limits = makeLimits(d1, undefined);
  addPeople(sqlite, "1", "2");
  for (let i = 0; i < DAY_THINGS / 1000; i++) await limits.things("1", 1000);
  assert.equal((await thrown(limits.things("1", 1))).status, 429);
  assert.equal((await thrown(limits.things("2", DAY_THINGS + 1))).status, 429);
  await limits.things("2", 1);
  assert.deepEqual(sqlite.prepare("SELECT things FROM days ORDER BY person").all().map((r) => r.things), [DAY_THINGS, 1]);
});

test("two browsers that come first at the same time make one account, with its beginnings", async () => {
  const { d1, sqlite } = testD1(), started: string[] = [];
  const sessions = sessionsIn(d1, "one", { starting: [(_, person) => { started.push(person); return []; }] });
  const tokens = await Promise.all([1, 2, 3].map(() => sessions.begin({ google: "5", name: "Eve" }, "")));
  const ids = await Promise.all(tokens.map(async (t) => (await sessions.find(t))?.id));
  assert.ok(ids[0] && new Set(ids).size === 1 && started.includes(ids[0]));
  assert.equal(sqlite.prepare("SELECT count(*) n FROM people").get()!.n, 1);
  // A failure at the beginnings leaves no account behind.
  await assert.rejects(sessionsIn(d1, "one", { starting: [(db) => [db.prepare("INSERT INTO people (id) VALUES (1)")]] }).begin({ google: "6", name: "Fay" }, ""));
  assert.equal(sqlite.prepare("SELECT count(*) n FROM people").get()!.n, 1);
});

test("every statement goes by an index", async () => {
  const { browser, asked, sqlite, d1 } = open(), ann = browser(), limits = makeLimits(d1, undefined, { random: () => 0 });
  addPeople(sqlite, "1");
  await limits.person("1");
  await limits.stocks("1", ["A"]);
  await ann.signIn("ann");
  await ann.ask("/file");
  await change(ann, "/auth/forget", (await me(ann)).id!);
  await ann.signIn("ann");
  await change(ann, "/auth/out", (await me(ann)).id!);
  assert.ok(new Set(asked).size >= 14);
  assert.ok(new Set(asked).size >= 9);
  for (const sql of new Set(asked)) {
    assert.deepEqual(wholeTables(sqlite, sql), [], sql);
  }
});

test("without the settings nothing is answered", () => {
  assert.throws(() => makeApp({ DB: testD1().d1 } as never), /missing/);
  assert.throws(() => open({ ADDRESS: "https://desk.example.com" }), /GOOGLE_STAND_IN/);
});
