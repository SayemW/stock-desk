// The check of the alerts by the clock, and the messages it sends: over stand-ins for the database, the
// prices and the push services.
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { beforeEach, test } from "node:test";
import { gzipSync } from "node:zlib";
import * as ece from "http_ece";
import { importJWK, jwtVerify } from "jose";
import { alertChecks, markMet, uncheckedSince, waitingAlerts, type Waiting } from "../src/functions/alert-store.ts";
import { makeApp, onlineOf, type Env } from "../src/functions/app.ts";
import { DAY_TESTS } from "../src/functions/limits.ts";
import { keep } from "../src/functions/own.ts";
import { inLine, isPushService, MOST_SENT, MOST_TOLD } from "../src/functions/push.ts";
import { sessionsIn } from "../src/functions/sessions.ts";
import { ruleOf } from "../src/server/online.ts";
import { askedOnce, type Known } from "../src/shared/alert-check.ts";
import { makeTimed, untilSettled, messageOf, MOST_MET, MOST_WATCHED } from "../src/functions/timed.ts";
import { FORM, type KnownFile } from "../src/shared/ready.ts";
import type { SparkDay } from "../src/shared/spark.ts";
import { testD1 } from "./d1.ts";

const DESK = "https://desk.example.com";
const clock = (time: string, day = "2026-12-22") => Date.parse(`${day}T${time}:00-05:00`);
const NOW = clock("12:30"), MINUTE = 60_000;

/** A browser's side of push: its address, its keys, and reading what comes. */
function device(endpoint: string) {
  const keys = createECDH("prime256v1"), auth = randomBytes(16);
  keys.generateKeys();
  return {
    subscription: { endpoint, expirationTime: null, keys: { p256dh: keys.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } },
    read: (body: Uint8Array) => JSON.parse(ece.decrypt(Buffer.from(body), { version: "aes128gcm", privateKey: keys, authSecret: auth.toString("base64url") }).toString()) as Record<string, string>,
  };
}

/** What push services got, and how each answers. */
let pushed: { url: string; body: Uint8Array; authorization: string; redirect: string | undefined }[] = [];
let answers: Record<string, number | "down"> = {};
beforeEach(() => { pushed = []; answers = {}; });
globalThis.fetch = async (input, init) => {
  const url = String(input), status = answers[url] ?? 201;
  if (status === "down") throw new TypeError("fetch failed");
  pushed.push({ url, body: init!.body as Uint8Array, authorization: new Headers(init!.headers).get("authorization")!, redirect: init!.redirect });
  return new Response(null, { status, headers: { location: "https://example.com/" } });
};

function open(known: KnownFile | null = { day: "2026-12-21", stocks: {} }, fund?: (symbol: string) => Promise<Known | null>) {
  const asked: string[] = [], { d1, sqlite } = testD1({ asked }), files: string[] = [];
  const env: Env = {
    DB: d1, PAST: testD1({ folder: "migrations-past" }).d1, GOOGLE_CLIENT_ID: "desk", GOOGLE_CLIENT_SECRET: "trial", ADDRESS: DESK, WHO: "anyone",
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
    NIGHT: { async fetch(address) {
      const { pathname } = new URL(address);
      files.push(pathname);
      if (pathname === "/n/current") return new Response("2026-12-21-2230\n");
      return pathname === "/n/2026-12-21-2230/known" && known ? new Response(gzipSync(JSON.stringify(known))) : new Response(null, { status: 404 });
    } },
  };
  const { app } = makeApp(env), sessions = sessionsIn(d1, ruleOf(onlineOf(env)), { starting: [(db, id) => [db.prepare("INSERT INTO own_people (person) VALUES (?)").bind(id)]] });
  const prices = new Map<string, SparkDay>(), requests: string[][] = [];
  const timed = makeTimed({
    async days(symbols) { requests.push(symbols); return new Map(symbols.flatMap((s) => (prices.has(s) ? [[s, prices.get(s)!]] : []))); },
    minutes: async () => { throw new Error("not needed"); },
    ...(fund && { others: askedOnce(fund) }),
  });
  const price = (symbol: string, at: number, now = NOW) => prices.set(symbol, { price: at, at: now, previousClose: 100, high: at, low: at, volume: 1 });

  async function person(name: string, endpoint?: string) {
    const token = await sessions.begin({ google: name, name }, ""), id = (await sessions.find(token))!.id;
    const ask = (method: string, path: string, body?: unknown) => app.request(`${DESK}${path}`, { method, headers: { cookie: `__Host-session=${token}`, "x-person": id, origin: DESK }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    const own = device(endpoint ?? `https://fcm.googleapis.com/fcm/send/${name}`);
    const allow = async () => (await ask("PUT", "/api/push", own.subscription)).status;
    const watch = (symbol: string, target: number | null, more: Record<string, unknown> = {}) => keep(d1, id, { kind: "alert", item: `${symbol} ${String(more.kind ?? "price")}`, value: { symbol, kind: "price", above: true, target, since: NOW - 60 * MINUTE, ...more } }, { now: NOW - 60 * MINUTE });
    return { id, token, ask, allow, watch, read: own.read, subscription: own.subscription };
  }
  const count = (table: string) => Number(sqlite.prepare(`SELECT count(*) n FROM ${table}`).get()!.n);
  return { env, d1, sqlite, asked, files, sessions, timed, price, requests, person, count };
}

test("an alert that is met reaches the person's device once, encrypted and signed", async () => {
  const { env, timed, price, person, count, d1 } = open(), ann = await person("ann");
  assert.equal(await ann.allow(), 204);
  await ann.watch("NVDA", 180.5);
  price("NVDA", 180.4);
  assert.deepEqual(await timed.minute(env, NOW), { stocks: 1, met: 0, later: 0, failed: 0, sent: 0, again: 0, given_up: 0, waited: 0 });
  price("NVDA", 181, NOW + MINUTE);
  assert.deepEqual(await timed.minute(env, NOW + MINUTE), { stocks: 1, met: 1, later: 0, failed: 0, sent: 1, again: 0, given_up: 0, waited: 0 });
  assert.deepEqual(ann.read(pushed[0]!.body), { symbol: "NVDA", tag: "NVDA price above 180.50 2026-12-22", title: "NVDA above 180.50", body: "At 12:31, New York time" });
  assert.deepEqual([pushed[0]!.redirect, count("push_waiting"), (await alertChecks(d1)).checked], ["manual", 0, NOW + MINUTE]);
  assert.ok(!Buffer.from(pushed[0]!.body).includes("NVDA"));

  const { key } = await (await ann.ask("GET", "/api/push")).json() as { key: string }, raw = Buffer.from(key, "base64url");
  const jwk = { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") };
  const { payload } = await jwtVerify(/t=([^,]+)/.exec(pushed[0]!.authorization)![1]!, await importJWK(jwk, "ES256"));
  assert.deepEqual([payload.aud, payload.sub], ["https://fcm.googleapis.com", DESK]);

  await timed.minute(env, NOW + 2 * MINUTE);
  assert.equal(pushed.length, 1);
});

test("an average comes from the night's file, which is read once", async () => {
  const { env, timed, price, person, files, requests } = open({ day: "2026-12-21", stocks: { NVDA: [100, 105, 90], A: [10, 9, null] } }), ann = await person("ann");
  await ann.allow();
  await ann.watch("NVDA", null, { kind: "sma50" });
  await ann.watch("NVDA", null, { kind: "sma200", above: false });
  price("NVDA", 106);
  await timed.minute(env, NOW);
  await timed.minute(env, NOW + MINUTE);
  assert.deepEqual(pushed.map((p) => ann.read(p.body).title), ["NVDA above its 50-day average, 105.00"]);
  assert.equal(files.filter((f) => f.endsWith("known")).length, 1);
  assert.deepEqual(requests[0], ["NVDA"]);
});

test("without the night's file prices are still checked", async () => {
  const { env, timed, price, person } = open(null), ann = await person("ann");
  await ann.allow();
  await ann.watch("NVDA", 100);
  await ann.watch("NVDA", null, { kind: "sma50" });
  price("NVDA", 106);
  assert.equal((await timed.minute(env, NOW))!.sent, 1);
});

test("a night of another form isn't read, and what was met meanwhile is found once it fits", async (t) => {
  const { env, timed, price, person, files, d1 } = open({ day: "2026-12-21", stocks: { NVDA: [100, 105, 90] } }), ann = await person("ann");
  const log = t.mock.method(console, "error", () => {}), { NIGHT } = env, settled = clock("16:30");
  await ann.allow();
  await ann.watch("NVDA", null, { kind: "sma50" });
  await ann.watch("NVDA", 104);
  env.NIGHT = { fetch: async (address) => (address.endsWith("current") ? new Response(`2026-12-21-f${FORM + 1}-2230`) : NIGHT.fetch(address)) };
  price("NVDA", 106, settled);
  await timed.minute(env, settled);
  assert.deepEqual(pushed.map((p) => ann.read(p.body).title), ["NVDA above 104.00"], "prices are checked all the same");
  assert.deepEqual([files, log.mock.calls[0]!.arguments[1]], [[], "It's of another form than this code reads"]);
  assert.ok((await alertChecks(d1)).checked < settled, "the evening's last look isn't over");
  env.NIGHT = NIGHT;
  await timed.minute(env, settled + MINUTE);
  assert.equal(ann.read(pushed[1]!.body).title, "NVDA above its 50-day average, 105.00");
  assert.equal(await timed.minute(env, settled + 2 * MINUTE).then((m) => m!.stocks), 0, "now it is");
});

test("one that fails stops no other, and is tried again; a browser that withdrew is forgotten", async () => {
  const { env, timed, price, person, count } = open();
  const people = [];
  for (const name of ["ann", "ben", "carl", "dora"]) people.push(await person(name));
  for (const one of people) {
    await one.allow();
    await one.watch("NVDA", 100);
  }
  const [ann, ben, carl] = people.map((p) => p.subscription.endpoint);
  answers = { [ann!]: "down", [ben!]: 410, [carl!]: 307 };
  price("NVDA", 101);
  assert.deepEqual(await timed.minute(env, NOW), { stocks: 1, met: 4, later: 0, failed: 0, sent: 1, again: 1, given_up: 2, waited: 0 });
  // Where it was led on to wasn't asked.
  assert.ok(pushed.every((p) => isPushService(p.url)));
  assert.deepEqual([count("push_devices"), count("push_waiting")], [3, 1]);
  answers = {};
  const later = await timed.minute(env, NOW + 2 * MINUTE);
  assert.deepEqual([later!.sent, later!.waited], [1, 120]);
  answers = { [ann!]: 503 };
  await people[0]!.watch("AMD", 100);
  price("AMD", 101, NOW + 3 * MINUTE);
  const tries = [];
  for (let i = 3; i < 7; i++) tries.push((await timed.minute(env, NOW + i * MINUTE))!);
  assert.deepEqual(tries.map((t) => [t.again, t.given_up]), [[1, 0], [1, 0], [0, 1], [0, 0]]);
});

test("a broken alert, or one whose person can't be written, holds up nobody", async () => {
  const { env, timed, price, person, sqlite, d1 } = open(), ann = await person("ann"), ben = await person("ben");
  await ben.allow();
  await ann.watch("NVDA", 100);
  await ben.watch("NVDA", 100);
  sqlite.exec(`CREATE TRIGGER t BEFORE UPDATE ON own WHEN NEW.person = '${ann.id}' BEGIN SELECT RAISE(ABORT, 'no'); END`);
  price("NVDA", 101);
  const done = await timed.minute(env, NOW);
  assert.deepEqual([done!.met, done!.failed, done!.sent], [1, 1, 1]);
  assert.equal((await alertChecks(d1)).checked, NOW);
});

test("with more met than fit, the oldest go first and the others follow", async () => {
  const { env, timed, price, person, asked } = open(), ann = await person("ann");
  await ann.allow();
  for (let i = 0; i < 9; i++) {
    await ann.watch(`S${i}`, 100);
    price(`S${i}`, 101, NOW - i * 1000);
  }
  asked.length = 0;
  const first = await timed.minute(env, NOW);
  assert.deepEqual([first!.met, first!.later, first!.sent], [MOST_MET, 9 - MOST_MET, MOST_MET]);
  assert.ok(asked.length <= 50, String(asked.length));
  const second = await timed.minute(env, NOW + MINUTE);
  assert.deepEqual([second!.met, second!.later, second!.sent], [4, 1, 4]);
  assert.deepEqual(pushed.slice(0, 4).map((p) => ann.read(p.body).symbol).sort(), ["S5", "S6", "S7", "S8"]);
});

test("one person's many alerts hold up nobody else's, neither marked nor in line", async () => {
  const { env, timed, price, person, sqlite } = open(), ann = await person("ann"), ben = await person("ben");
  await ann.allow();
  await ben.allow();
  // Ann's are all met before Ben's.
  for (let i = 0; i < 20; i++) {
    await ann.watch(`S${i}`, 100);
    price(`S${i}`, 101, NOW - MINUTE);
  }
  await ben.watch("NVDA", 100);
  price("NVDA", 101);
  const insert = sqlite.prepare("INSERT INTO push_waiting (session, person, text, met) SELECT session, person, '{}', ? FROM push_devices WHERE person = ?");
  for (let i = 0; i < 40; i++) insert.run(NOW - MINUTE, ann.id);
  await timed.minute(env, NOW);
  assert.deepEqual([pushed.length, pushed.filter((p) => p.url === ben.subscription.endpoint).length], [MOST_SENT, 1]);
});

test("a person is told of so many alerts a day, and the others are marked all the same", async () => {
  const { env, timed, price, person, sqlite } = open(), ann = await person("ann");
  await ann.allow();
  sqlite.prepare("INSERT OR REPLACE INTO days (day, person, calls, told) VALUES ('2026-12-22', ?, 20, ?)").run(ann.id, MOST_TOLD - 1);
  for (const symbol of ["A", "B"]) {
    await ann.watch(symbol, 100);
    price(symbol, 101);
  }
  const { met, sent } = (await timed.minute(env, NOW))!;
  assert.deepEqual([met, sent], [2, 1]);
  await ann.watch("C", 100);
  price("C", 101, NOW + 1440 * MINUTE);
  assert.equal((await timed.minute(env, NOW + 1440 * MINUTE))!.sent, 1);
});

test("a browser where somebody else signs in gets the messages of that person only", async () => {
  const { env, timed, price, person, count } = open(), shared = "https://fcm.googleapis.com/fcm/send/shared";
  const ann = await person("ann", shared), ben = await person("ben", shared);
  assert.deepEqual([await ann.allow(), await ben.allow(), count("push_devices")], [204, 204, 1]);
  await ann.watch("NVDA", 100);
  await ben.watch("AMD", 100);
  for (const symbol of ["NVDA", "AMD"]) price(symbol, 101);
  await timed.minute(env, NOW);
  assert.deepEqual(pushed.map((p) => ben.read(p.body).symbol), ["AMD"]);
  // Allowed again by the same person, it stays one.
  assert.deepEqual([await ben.allow(), count("push_devices")], [204, 1]);
});

test("a broken file of the night is told in the log without a piece of it", async (t) => {
  const { env, timed, price, person } = open(), ann = await person("ann"), log = t.mock.method(console, "error", () => {});
  env.NIGHT = { fetch: async (address) => new Response(address.endsWith("current") ? "n" : gzipSync('{"day": 123.45 x')) };
  await ann.watch("NVDA", null, { kind: "sma50" });
  price("NVDA", 101);
  await timed.minute(env, NOW);
  assert.deepEqual(log.mock.calls.map((c) => c.arguments), [["The night's file:", "SyntaxError"]]);
});

test("with more stocks than one minute has room for, all get their turn", async () => {
  const { env, timed, person, sqlite, requests } = open(), ann = await person("ann"), n = MOST_WATCHED + 30;
  const insert = sqlite.prepare("INSERT INTO own (person, kind, item, changed, size, value) VALUES (?, 'alert', ?, 1, 1, ?)");
  for (let i = 0; i < n; i++) insert.run(ann.id, String(i), JSON.stringify({ symbol: `S${i}`, kind: "price", above: true, target: 5, since: 0 }));
  await timed.minute(env, NOW);
  assert.ok(requests.length + 10 + MOST_SENT + 2 <= 50 && requests.every((r) => r.length <= 20));
  await timed.minute(env, NOW + MINUTE);
  assert.equal(new Set(requests.flat()).size, n);
});

test("an alert changed in the meantime tells nobody", async () => {
  const { person, d1, count } = open(), ann = await person("ann"), found = { at: NOW, price: 101, level: 100 };
  await ann.allow();
  await ann.watch("NVDA", 100);
  const mark = async (waiting: Waiting) => markMet(d1, waiting, found, NOW, inLine(d1, ann.id, messageOf(waiting, found), NOW, NOW));
  const [before] = await waitingAlerts(d1);
  await ann.watch("NVDA", 150);
  assert.equal(await mark(before!), false);
  assert.equal(count("push_waiting"), 0);
  // Two runs at once mark it and tell it once.
  const [now] = await waitingAlerts(d1), both = await Promise.all([mark(now!), mark(now!)]);
  assert.deepEqual([both.sort(), count("push_waiting")], [[false, true], 1]);
});

test("nothing is asked while there is no trading, and once in the evening is enough", async () => {
  const { env, timed, price, person, requests } = open(), ann = await person("ann");
  await ann.watch("NVDA", 200);
  price("NVDA", 100);
  assert.equal(await timed.minute(env, clock("08:00")), null);
  assert.equal(await timed.minute(env, clock("12:00", "2026-12-25")), null);
  assert.equal(requests.length, 0);
  price("NVDA", 100, clock("16:00"));
  for (const time of ["16:15", "16:16", "17:30"]) await timed.minute(env, clock(time));
  assert.equal(requests.length, 1);
});

test("the evening's look goes on until the days of every ETF are there, but not for one that never answers", async () => {
  const names = ["AAF", "BBF", "CCF", "DDF", "EEF"], before: Known = { day: "2026-12-21", close: 100, mean49: null, mean199: null, splits: [] };
  const { env, d1, timed, price, person } = open(undefined, async (symbol) => { if (symbol === "CCF") throw new Error("no days"); return before; });
  const ann = await person("ann"), stocks: number[] = [];
  await ann.allow();
  for (const name of names) { price(name, 111, clock("16:00")); await ann.watch(name, name === "EEF" ? 200 : 110); }
  for (let minute = 0; minute < 8; minute++) stocks.push((await timed.minute(env, clock("16:30") + minute * MINUTE))!.stocks);
  assert.equal(pushed.length, 3);
  assert.ok((await alertChecks(d1)).checked > 0);
  assert.equal(stocks.at(-1), 0, "then it's over");
});

test("a check that is missing is known after five minutes, and the night isn't missing one", () => {
  const evening = clock("16:12", "2026-12-21"), since = (checked: number, now: string, day?: string) => uncheckedSince(checked, clock(now, day));
  // Before trading, in its first minutes, and at the weekend.
  assert.deepEqual([since(evening, "09:00"), since(evening, "09:34"), since(evening, "12:00", "2026-12-26")], [null, null, null]);
  assert.equal(since(evening, "09:36"), clock("09:30"));
  assert.deepEqual([since(clock("12:26"), "12:30"), since(clock("12:20"), "12:30")], [null, clock("12:20")]);
  // After the close one more is due, once its prices are final.
  assert.deepEqual([since(clock("16:09"), "16:14"), since(clock("16:09"), "16:16"), since(clock("16:10"), "20:00")], [null, clock("16:09"), null]);
});

test("only the browsers' push services are taken", async () => {
  for (const good of ["https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a", "https://web.push.apple.com/a", "https://db5p.notify.windows.com/w/?token=a"]) assert.ok(isPushService(good), good);
  for (const bad of [
    "http://fcm.googleapis.com/a", "https://fcm.googleapis.com.example.com/a", "https://example.com/fcm.googleapis.com", "https://xfcm.googleapis.com/", "https://evilpush.apple.com/a",
    "https://fcm.googleapis.com:8443/a", "https://a@fcm.googleapis.com/", "https://127.0.0.1/", "https://fcm.googleapis.com./a", "file:///etc/passwd", "",
  ]) assert.ok(!isPushService(bad), bad);
  const { person, count } = open(), ann = await person("ann"), { subscription: s } = ann;
  const wrong = [null, {}, { ...s, endpoint: "https://example.com/" }, { ...s, keys: { ...s.keys, p256dh: "x" } }, { ...s, keys: { p256dh: s.keys.p256dh } }, { ...s, endpoint: `${s.endpoint}${"x".repeat(1000)}` }];
  for (const body of wrong) assert.equal((await ann.ask("PUT", "/api/push", body)).status, 400);
  assert.equal((await ann.ask("PUT", "/api/push", { ...s, more: "x".repeat(5000) })).status, 413);
  assert.equal(count("push_devices"), 0);
});

test("messages end with signing out, switching off and deleting the account", async () => {
  const { env, timed, price, person, sessions, count, sqlite } = open(), ann = await person("ann"), ben = await person("ben"), carl = await person("carl");
  for (const one of [ann, ben, carl]) {
    await one.allow();
    await one.watch("NVDA", 100);
  }
  assert.equal((await (await ann.ask("GET", "/api/push")).json() as { endpoint: string }).endpoint, ann.subscription.endpoint);
  await sessions.end(ann.token);
  assert.equal((await ben.ask("DELETE", "/api/push")).status, 204);
  sqlite.prepare("INSERT INTO push_waiting (session, person, text, met) VALUES ('x', ?, '', 1)").run(carl.id);
  assert.equal((await carl.ask("POST", "/auth/forget")).status, 204);
  assert.deepEqual([count("push_waiting"), count("push_devices")], [0, 1]);
  price("NVDA", 101);
  assert.equal((await timed.minute(env, NOW))!.sent, 0);
  assert.equal(pushed.length, 0);
  await timed.daily(env, NOW);
  assert.equal(count("push_devices"), 0);
});

test("there is one key for good, also when two ask first at once, and no answer has its private part", async () => {
  const { person, sqlite } = open(), ann = await person("ann");
  const texts = await Promise.all([1, 2, 3].map(async () => (await ann.ask("GET", "/api/push")).text()));
  assert.equal(new Set(texts).size, 1);
  const kept = sqlite.prepare("SELECT * FROM push_key").all();
  assert.equal(kept.length, 1);
  assert.ok(texts[0]!.includes(String(kept[0]!.public)) && !texts[0]!.includes(String(kept[0]!.private)));
});

test("a test message goes at once, to the device that asks, and leaves the day to alerts", async () => {
  const { env, timed, price, person, count, sqlite } = open(), ann = await person("ann"), ben = await person("ben");
  const send = async (who: typeof ann) => {
    const answer = await who.ask("POST", "/api/push/test");
    return { status: answer.status, error: answer.ok ? "" : ((await answer.json()) as { error: string }).error };
  };
  // Not by its rows: one call in twenty, by chance, is counted there too.
  const tests = () => sqlite.prepare("SELECT coalesce(sum(tests), 0) n FROM days").get()!.n;
  assert.deepEqual([(await send(ann)).status, pushed.length, tests()], [409, 0, 0]);
  await ann.allow();
  await ben.allow();
  assert.equal((await send(ann)).status, 204);
  const { title, symbol } = ann.read(pushed[0]!.body);
  assert.deepEqual([pushed.length, pushed[0]!.url, title, symbol, count("push_waiting")], [1, ann.subscription.endpoint, "Test message", "", 0]);
  answers = { [ann.subscription.endpoint]: 503 };
  assert.match((await send(ann)).error, /try again later/);
  answers = {};
  for (let i = 2; i < DAY_TESTS; i++) assert.equal((await send(ann)).status, 204);
  assert.deepEqual([await send(ann).then((s) => s.status), pushed.length], [429, DAY_TESTS], "no more in a day");
  assert.equal((await send(ben)).status, 204, "each has a day of their own");
  assert.equal(sqlite.prepare("SELECT sum(told) n FROM days").get()!.n, 0, "none is taken from the day's alerts");
  await ann.watch("NVDA", 100);
  price("NVDA", 101);
  assert.equal((await timed.minute(env, NOW))!.sent, 1);
  answers = { [ben.subscription.endpoint]: 410 };
  assert.match((await send(ben)).error, /switch them on again/);
  assert.equal(count("push_devices"), 1);
});

test("a check waits until Yahoo has the minute that has just ended", () => {
  const at = Date.UTC(2026, 11, 23, 18, 0);
  assert.deepEqual([at, at + 400, at + 20_000, at + 59_999].map(untilSettled), [20_000, 19_600, 0, 0]);
});
