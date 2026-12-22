import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type RequestListener, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { HttpError, Limited } from "../src/server/fetch.ts";
import { addressOf, forVisitor, pageFiles, sendError, sendJson } from "../src/server/outside.ts";

const from = (remoteAddress: string, forwarded?: string, url = "/api/x") =>
  ({ url, socket: { remoteAddress }, headers: forwarded === undefined ? {} : { "x-forwarded-for": forwarded } }) as unknown as IncomingMessage;

/** Starts a server for one test, and gives what asks it. Nothing is unpacked, unlike with `fetch`. */
async function serve(t: TestContext, listener: RequestListener) {
  const server = createServer(listener).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  return (path: string, headers: Record<string, string> = {}, method = "GET") => new Promise<{ status: number; headers: IncomingMessage["headers"]; body: Buffer }>((done, failed) => {
    request({ port, host: "127.0.0.1", path, headers, method, agent: false }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (part: Buffer) => parts.push(part)).on("end", () => done({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }));
    }).on("error", failed).end();
  });
}

test("a visitor's address is the connection's own, or the last one that a proxy on this machine wrote", () => {
  assert.equal(addressOf(from("203.0.113.5")), "203.0.113.5");
  assert.equal(addressOf(from("203.0.113.5", "198.51.100.1")), "203.0.113.5"); // anyone can write that
  assert.equal(addressOf(from("127.0.0.1", "198.51.100.1, 203.0.113.9")), "203.0.113.9");
  assert.equal(addressOf(from("::ffff:127.0.0.1", "203.0.113.9")), "203.0.113.9");
  assert.equal(addressOf(from("::1", "not an address")), addressOf(from("::1")));
});

test("addresses of version 6 count by their first half", () => {
  const one = addressOf(from("2001:db8:1:2::5"));
  assert.equal(one, "2001:db8:1:2");
  assert.equal(addressOf(from("2001:db8:1:2:ffff:1:2:3")), one);
  assert.notEqual(addressOf(from("2001:db8:1:3::5")), one);
  assert.equal(addressOf(from("fe80::1%eth0")), "fe80:0:0:0");
});

test("too many requests are refused, by address and by person, and sooner for signing in", () => {
  const many = (n: number, ask: (i: number) => void) => { for (let i = 0; i < n; i++) ask(i); };
  const go = (address: string, person: string | null = null, url?: string) => forVisitor(from(address, undefined, url), person, () => "fine");
  many(300, () => go("192.0.2.1"));
  assert.throws(() => go("192.0.2.1"), (e) => e instanceof Limited && e.status === 429 && e.seconds >= 1);
  assert.equal(go("192.0.2.2"), "fine");
  // From ever new addresses, but signed in as the same person.
  many(300, (i) => go(`198.51.100.${i % 250}`, "7"));
  assert.throws(() => go("192.0.2.3", "7"), Limited);
  assert.equal(go("192.0.2.4", "8"), "fine");
  many(20, () => go("192.0.2.5", null, "/auth/start"));
  assert.throws(() => go("192.0.2.5", null, "/auth/start"), Limited);
  assert.equal(go("192.0.2.5"), "fine");
});

test("answers are compressed as the browser takes it, and small ones not at all", async (t) => {
  const large = { rows: Array.from({ length: 500 }, (_, i) => `stock ${i}`) }, text = JSON.stringify(large);
  const ask = await serve(t, (req, res) => void sendJson(req, res, req.url === "/api/small" ? 1 : large));
  const br = await ask("/api/x", { "accept-encoding": "gzip, br" }), gz = await ask("/api/x", { "accept-encoding": "gzip, br;q=0" }), bare = await ask("/api/x");
  assert.deepEqual([br, gz, bare].map((a) => a.headers["content-encoding"]), ["br", "gzip", undefined]);
  assert.deepEqual([brotliDecompressSync(br.body), gunzipSync(gz.body), bare.body].map(String), [text, text, text]);
  assert.ok(br.body.length * 3 < text.length);
  const small = await ask("/api/small", { "accept-encoding": "br" });
  assert.deepEqual([small.headers["content-encoding"], String(small.body)], [undefined, "1"]);
  assert.match(String(br.headers["content-security-policy"]), /default-src 'self'/);
});

test("the browser keeps only what is the same for everybody, and asks each time", async (t) => {
  let value = "a";
  const ask = await serve(t, (req, res) => void sendJson(req, res, value));
  const first = await ask("/api/ratings?day=2026-01-05"), tag = { "if-none-match": first.headers.etag! };
  assert.equal(first.headers["cache-control"], "private, no-cache");
  const again = await ask("/api/ratings", tag);
  assert.deepEqual([again.status, again.body.length], [304, 0]);
  value = "b";
  assert.deepEqual([(await ask("/api/ratings", tag)).status, String((await ask("/api/ratings", tag)).body)], [200, '"b"']);
  // Lists, whatever is personal, and any route that nobody has thought about.
  for (const path of ["/api/watch", "/api/own", "/api/new-route", "/api/"]) {
    const { headers } = await ask(path, tag);
    assert.deepEqual([headers["cache-control"], headers.etag], ["no-store", undefined], path);
  }
  assert.equal((await ask("/api/ratings", {}, "POST")).headers["cache-control"], "no-store");
});

test("visitors get a plain line about what wasn't foreseen, and the log no more than its message", async (t) => {
  const logged: unknown[] = [];
  t.mock.method(console, "error", (...parts: unknown[]) => logged.push(...parts));
  const odd = Object.assign(new Error("connect to 10.0.0.5"), { headers: { "user-agent": "someone@example.com" } });
  const errors: Record<string, Error> = { odd, known: new HttpError(404, "No US stock with the symbol X"), none: new Error("No prices for X"), much: new Limited(429, 7) };
  const ask = await serve(t, (req, res) => void sendError(req, res, errors[req.url!.split(/[/?]/)[2]!], !req.url!.endsWith("home")));
  const said = async (path: string) => { const { status, body } = await ask(path); return [status, (JSON.parse(String(body)) as { error: string }).error]; };
  assert.deepEqual(await said("/api/odd?code=secret"), [502, "Something went wrong. Please try again in a moment."]);
  assert.deepEqual(await said("/api/odd?home"), [502, "connect to 10.0.0.5"]);
  assert.deepEqual(await said("/api/known"), [404, "No US stock with the symbol X"]);
  assert.deepEqual(await said("/api/none"), [502, "No prices for X"]);
  assert.equal((await ask("/api/much")).headers["retry-after"], "7");
  assert.doesNotMatch(logged.map(String).join(" "), /secret|example\.com/);
});

test("the page's files come compressed, once each until they change, and nothing else does", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "desk-page-")), put = (name: string, text: string) => writeFileSync(join(folder, name), text);
  put("index.html", "<p>hello</p>".repeat(200));
  put("secret.sqlite", "no");
  const files = pageFiles(folder), ask = await serve(t, (req, res) => void files(req, res, req.url!));
  const first = await ask("/", { "accept-encoding": "br" });
  assert.equal(String(brotliDecompressSync(first.body)), "<p>hello</p>".repeat(200));
  assert.equal(first.headers["content-type"], "text/html; charset=utf-8");
  assert.equal((await ask("/index.html", { "if-none-match": first.headers.etag! })).status, 304);
  put("index.html", "new");
  assert.equal(String((await ask("/", { "if-none-match": first.headers.etag! })).body), "new");
  assert.deepEqual([(await ask("/", {}, "HEAD")).body.length, (await ask("/", {}, "HEAD")).headers["content-length"]], [0, "3"]);
  for (const path of ["/secret.sqlite", "/../package.json", "/gone.js", "/.."]) assert.equal((await ask(path)).status, 404, path);
});
