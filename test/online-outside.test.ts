// The outside on the real server, at a public address.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { test } from "node:test";
import { readOnline } from "../src/server/online.ts";
import { makeServer } from "../src/server/server.ts";
import { listen } from "./google.ts";

mkdirSync("dist", { recursive: true });
if (!existsSync("dist/sign-in.html")) writeFileSync("dist/sign-in.html", readFileSync("src/web/sign-in.html"));

test("limits stand before the gate, whatever way the address is written, and answers go through it before they may be kept", async (t) => {
  const settings = { GOOGLE_CLIENT_ID: "desk", GOOGLE_CLIENT_SECRET: "trial", ADDRESS: "http://localhost:1", GOOGLE_STAND_IN: "http://localhost:2" };
  const server = (who: string) => makeServer(readOnline({ ...settings, WHO: who, ...(who === "invited" ? { INVITED: "ann@example.com" } : {}) })!, "127.0.0.1");
  const open = async (who: string) => { const one = server(who); t.after(() => { one.closeAllConnections(); one.close(); }); return Number(new URL(await listen(one, 0)).port); };
  // `fetch` would tidy the path.
  const ask = (port: number, path: string, headers: Record<string, string>) => new Promise<{ status: number; headers: Record<string, unknown> }>((done, failed) => {
    request({ port, host: "127.0.0.1", path, headers, agent: false }, (res) => { res.resume(); done({ status: res.statusCode!, headers: res.headers }); }).on("error", failed).end();
  });
  const anyone = await open("anyone"), invited = await open("invited");

  const measures = await ask(anyone, "/api/measures", { "x-forwarded-for": "192.0.2.1" }), tag = { "if-none-match": String(measures.headers.etag) };
  assert.deepEqual([measures.status, measures.headers["cache-control"]], [200, "private, no-cache"]);
  assert.equal((await ask(anyone, "/api/measures", { ...tag, "x-forwarded-for": "192.0.2.1" })).status, 304);
  assert.equal((await ask(invited, "/api/measures", { ...tag, "x-forwarded-for": "192.0.2.1" })).status, 401);
  for (const path of ["/api/watch", "/api/measures/../watch"]) assert.equal((await ask(anyone, path, { "x-forwarded-for": "192.0.2.1" })).headers["cache-control"], "no-store");

  const told = { "x-forwarded-for": "192.0.2.2" };
  for (let i = 0; i < 20; i++) assert.notEqual((await ask(invited, i % 2 ? "/./auth/back" : "/auth/back", told)).status, 429);
  const refused = await ask(invited, "/./auth/back", told);
  assert.deepEqual([refused.status, Number(refused.headers["retry-after"]) > 0], [429, true]);
  // Opening the page and signing out aren't held back with it.
  assert.equal((await ask(invited, "/auth/me", told)).status, 200);
  assert.equal((await ask(invited, "/auth/back", { "x-forwarded-for": "192.0.2.3" })).status === 429, false);
});
