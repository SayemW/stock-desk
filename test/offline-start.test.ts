// A new app that has no connection at its first look fetches everything at a later one.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.SEC = "0";
const { cached } = await import("../src/server/db.ts");
const { refresh, status } = await import("../src/server/refresh.ts");

test("a first look without a connection doesn't keep the later ones from asking for prices", async (t) => {
  const asked: string[] = [];
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  // The waits between tries for the published data.
  t.mock.method(globalThis, "setTimeout", ((run: () => void) => { setImmediate(run); return { unref() {} }; }) as never);
  await refresh();
  await cached("symbols:3", 3_600_000, async () => [{ symbol: "KO", name: "Coca-Cola Company (The)", exchange: "NYSE" }]);
  assert.equal((await status()).arriving?.what, "offline");
  t.mock.method(globalThis, "fetch", async (url: string | URL) => { asked.push(new URL(url).pathname); return new Response("", { status: 404 }); });
  await refresh();
  assert.ok(asked.some((path) => path.includes("/spark")), "the closes");
  assert.ok(asked.some((path) => path.includes("/chart/KO")), "and the days");
});
