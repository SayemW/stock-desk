// A new app that has no connection at its first look fetches everything at a later one.
import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import { test, type TestContext } from "node:test";
import timers from "node:timers/promises";

process.env.SEC = "0";
const { cached, db } = await import("../src/server/db.ts");
const { refresh, status } = await import("../src/server/refresh.ts");

/** Without the waits between tries, and with nothing in the log. */
function quick(t: TestContext) {
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "setTimeout", ((run: () => void) => { setImmediate(run); return { unref() {} }; }) as never);
  // The look for published data waits by these: 50 seconds in all.
  t.mock.method(timers, "setTimeout", async () => {});
  syncBuiltinESMExports();
}

test("a first look without a connection doesn't keep the later ones from asking for prices", async (t) => {
  const asked: string[] = [];
  quick(t);
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  await refresh();
  await cached("symbols:3", 3_600_000, async () => [{ symbol: "KO", name: "Coca-Cola Company (The)", exchange: "NYSE" }]);
  assert.equal((await status()).arriving?.what, "offline");
  t.mock.method(globalThis, "fetch", async (url: string | URL) => { asked.push(new URL(url).pathname); return new Response("", { status: 404 }); });
  await refresh();
  assert.ok(asked.some((path) => path.includes("/spark")), "the closes");
  assert.ok(asked.some((path) => path.includes("/chart/KO")), "and the days");
});

test("a first start that is cut off on the way says so, and isn't taken for finished", async (t) => {
  quick(t);
  db.exec("DELETE FROM prices; DELETE FROM cache WHERE key LIKE 'symbols%'");
  await cached("symbols:3", 3_600_000, async () => Array.from({ length: 40 }, (_, i) => ({ symbol: `X${i}`, name: `Company ${i}`, exchange: "NYSE" })));
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  await refresh();
  assert.equal((await status()).arriving?.what, "offline");
});
