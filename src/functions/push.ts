// Messages to people's devices (Web Push): where they go, what is in line, and sending them. The
// encryption and the signature are @block65/webcrypto-web-push's.
import { buildPushPayload } from "@block65/webcrypto-web-push";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { rows, type Database, type Statement } from "./d1.ts";
import { dayOf, type Limits } from "./limits.ts";
import { hashOf } from "./sessions.ts";
import { sessionToken, type Asking, type whoAsks } from "./who.ts";

export interface Message {
  title: string;
  body: string;
  /** For opening it from the message. */
  symbol: string;
  /** Another with the same one takes its place. */
  tag: string;
}

/** A person's devices that get a message: those signed in last. */
const MOST_DEVICES = 5;
/** Alerts that one person is told of in a day. Those after that are marked on the page only. */
export const MOST_TOLD = 50;
/** Messages sent at once: each takes the function's processor time, which is short. */
export const MOST_SENT = 5;
/** A message that a push service couldn't take is tried this often, and not after so long. */
const MOST_TRIES = 3;
const TOO_LATE = 60 * 60_000;

/** The push services of the browsers, by their whole name or its ending: nobody can have the function call another server. */
const SERVICES = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

export function isPushService(address: string): boolean {
  const url = URL.parse(address);
  return url?.protocol === "https:" && !url.port && !url.username && !url.password && SERVICES.some((name) => name.test(url.hostname));
}

// ---- The key ----

interface Key { publicKey: string; privateKey: string }
const base64url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/** The one key; the first call makes it. Of two that come first at once, the second finds the first one's. */
async function keyOf(db: Database): Promise<Key> {
  const kept = async () => (await rows(db, "SELECT public, private FROM push_key WHERE id = 1"))[0];
  let found = await kept();
  if (!found) {
    const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const { d } = await crypto.subtle.exportKey("jwk", privateKey);
    await rows(db, "INSERT INTO push_key (id, public, private) VALUES (1, ?, ?) ON CONFLICT DO NOTHING", base64url(await crypto.subtle.exportKey("raw", publicKey)), d!);
    found = (await kept())!;
  }
  return { publicKey: String(found.public), privateKey: String(found.private) };
}

// ---- Devices ----

interface Device { endpoint: string; p256dh: string; auth: string }

/** What a browser's `subscribe()` gave; null for anything else. */
function readDevice(sent: unknown): Device | null {
  const { endpoint, keys } = (sent ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const { p256dh, auth } = keys ?? {};
  if (typeof endpoint !== "string" || endpoint.length > 1000 || !isPushService(endpoint)) return null;
  // A point on the curve, uncompressed, and 16 bytes.
  if (typeof p256dh !== "string" || !/^B[\w-]{86}=?$/.test(p256dh) || typeof auth !== "string" || !/^[\w-]{22}={0,2}$/.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

function refuse(status: 400 | 409 | 413 | 503, error: string): never {
  throw new HTTPException(status, { res: Response.json({ error }, { status }) });
}

/** /api/push: the public key, and whether this browser gets messages. */
export function pushRoutes(db: Database, bySession: ReturnType<typeof whoAsks>["bySession"], limits: Pick<Limits, "test">, address: string) {
  const app = new Hono<Asking>(), session = (c: Context) => hashOf(sessionToken(c));
  app.use(bySession, async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });
  app.get("/", async (c) => {
    const { publicKey } = await keyOf(db), [device] = await rows(db, "SELECT endpoint FROM push_devices WHERE session = ?", await session(c));
    return c.json({ key: publicKey, endpoint: device?.endpoint ?? null });
  });
  app.put("/", bodyLimit({ maxSize: 4096, onError: () => refuse(413, "Too much at once") }), async (c) => {
    const device = readDevice(await c.req.json<unknown>().catch(() => null));
    if (!device) refuse(400, "This browser's messages can't be reached.");
    // It replaces the row of anybody who was signed in here before and has the same endpoint.
    await rows(db, "INSERT OR REPLACE INTO push_devices (session, person, endpoint, p256dh, auth) SELECT hash, person, ?, ?, ? FROM sessions WHERE hash = ?", device.endpoint, device.p256dh, device.auth, await session(c));
    return c.body(null, 204);
  });
  app.delete("/", async (c) => {
    await rows(db, "DELETE FROM push_devices WHERE session = ?", await session(c));
    return c.body(null, 204);
  });
  app.post("/test", async (c) => {
    await sendTest(db, address, await session(c), () => limits.test(c.get("person")));
    return c.body(null, 204);
  });
  return app;
}

/** For deleting an account. */
export const forgetPush = (db: Database, person: string): Statement[] =>
  ["push_waiting", "push_devices"].map((table) => db.prepare(`DELETE FROM ${table} WHERE person = ?`).bind(person));

/** What ended sessions leave behind, and messages that are too late for anybody. */
export const pastPush = (db: Database, now: number): Statement[] => [
  db.prepare("DELETE FROM push_devices WHERE session NOT IN (SELECT hash FROM sessions)"),
  db.prepare("DELETE FROM push_waiting WHERE met < ?").bind(now - TOO_LATE),
];

// ---- Sending ----

/** Puts a message in line for each device on which the person is signed in, if the change with this `stamp` was let in. */
export const inLine = (db: Database, person: string, message: Message, met: number, now: number) => (stamp: string): Statement[] => [
  db.prepare(`INSERT INTO push_waiting (session, person, text, met)
    SELECT d.session, d.person, ?, ? FROM push_devices d JOIN sessions s ON s.hash = d.session
    WHERE d.person = ? AND s.ends > ? AND EXISTS (SELECT 1 FROM own_people WHERE person = ? AND stamp = ?)
    AND NOT EXISTS (SELECT 1 FROM days WHERE day = ? AND person = ? AND told >= ?) ORDER BY s.ends DESC LIMIT ?`)
    .bind(JSON.stringify(message), met, person, now, person, stamp, dayOf(now), person, MOST_TOLD, MOST_DEVICES),
  db.prepare("INSERT INTO days (day, person, calls, told) SELECT ?, person, 0, 1 FROM own_people WHERE person = ? AND stamp = ? ON CONFLICT DO UPDATE SET told = told + 1").bind(dayOf(now), person, stamp),
];

interface Waiting extends Record<keyof Device, string> { session: string; person: string; text: string; met: number; tries: number }

export interface Sent {
  sent: number;
  /** To be tried again. */
  again: number;
  /** Not to be reached: the browser has withdrawn, or the push service refuses. */
  given_up: number;
  /** The longest that one of them has waited since its alert was met, in seconds. */
  waited: number;
}

async function sendOne(key: Key, address: string, { endpoint, p256dh, auth, text }: Device & { text: string }): Promise<"sent" | "again" | "gone" | "refused"> {
  const { headers, body, method } = await buildPushPayload(
    { data: text, options: { ttl: TOO_LATE / 1000, urgency: "high" } }, { endpoint, expirationTime: null, keys: { p256dh, auth } }, { subject: address, ...key },
  );
  // Looked at again: the address goes out from here. And wherever it would lead on to isn't followed.
  if (!isPushService(endpoint)) return "gone";
  const { status } = await fetch(endpoint, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(10_000) });
  if (status >= 200 && status < 300) return "sent";
  if (status === 404 || status === 410) return "gone";
  return status === 429 || status >= 500 ? "again" : "refused";
}

const TEST: Omit<Message, "tag"> = { title: "Test message", body: "This is how a met alert is told.", symbol: "" };

/** To the device that asks and no other, at once and not in line: whoever asks waits for what comes of it. */
async function sendTest(db: Database, address: string, session: string, count: () => Promise<void>): Promise<void> {
  const [device] = await rows(db, "SELECT endpoint, p256dh, auth FROM push_devices WHERE session = ?", session) as unknown as Device[];
  if (!device) refuse(409, "This device wasn't getting messages any more. Please switch them on again.");
  await count();
  const text = JSON.stringify({ ...TEST, tag: `test ${Date.now()}` } satisfies Message);
  const how = await sendOne(await keyOf(db), address, { ...device, text }).catch(() => "again" as const);
  if (how === "sent") return;
  if (how !== "gone") refuse(503, "The browser's service for messages didn't take it. Please try again later.");
  await rows(db, "DELETE FROM push_devices WHERE session = ? AND endpoint = ?", session, device.endpoint);
  refuse(409, "This device wasn't getting messages any more. Please switch them on again.");
}

/** Each person's oldest, then each one's second: nobody's many hold up the others. */
const NEXT = "SELECT id FROM push_waiting ORDER BY row_number() OVER (PARTITION BY person ORDER BY id), id LIMIT ?";

/**
 * Sends those that have waited longest, by turns between the people. Each is taken out of the line first, so that two runs at once
 * don't both send it, and put back if the push service couldn't take it. One that fails stops no other.
 */
export async function sendNext(db: Database, address: string, now: number): Promise<Sent> {
  const [found] = await db.batch<Waiting>([
    db.prepare(`SELECT w.session, w.person, w.text, w.met, w.tries, d.endpoint, d.p256dh, d.auth FROM push_waiting w
      JOIN push_devices d ON d.session = w.session JOIN sessions s ON s.hash = d.session WHERE w.id IN (${NEXT}) AND w.met >= ? AND s.ends > ?`).bind(MOST_SENT, now - TOO_LATE, now),
    db.prepare(`DELETE FROM push_waiting WHERE id IN (${NEXT})`).bind(MOST_SENT),
  ]);
  const waiting = found!.results, result: Sent = { sent: 0, again: 0, given_up: 0, waited: 0 };
  if (!waiting.length) return result;
  const key = await keyOf(db), after: Statement[] = [];
  await Promise.all(waiting.map(async (one) => {
    const how = await sendOne(key, address, one).catch(() => "again" as const);
    if (how === "sent") {
      result.sent++;
      result.waited = Math.max(result.waited, Math.round((now - one.met) / 1000));
    } else if (how === "again" && one.tries + 1 < MOST_TRIES) {
      result.again++;
      // Only while the account and the device are there.
      after.push(db.prepare("INSERT INTO push_waiting (session, person, text, met, tries) SELECT session, person, ?, ?, ? FROM push_devices WHERE session = ?").bind(one.text, one.met, one.tries + 1, one.session));
    } else {
      result.given_up++;
      if (how === "gone") after.push(db.prepare("DELETE FROM push_devices WHERE session = ? AND endpoint = ?").bind(one.session, one.endpoint));
    }
  }));
  if (after.length) await db.batch(after);
  return result;
}
