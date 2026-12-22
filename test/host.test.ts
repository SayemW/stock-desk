// What the host gives out: the page and a night's files, and to whom. And whether its settings fit the code.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Hono } from "hono";
import { fileRoutes } from "../src/functions/files.ts";
import * as entry from "../src/functions/main.ts";
import { DAILY, EVERY_MINUTE } from "../src/functions/timed.ts";
import { isServed } from "../scripts/host-files.ts";

const ADDRESS = "https://desk.example";
const NIGHT = "2026-12-22-2230";

/** The routes with a store that has everything, and someone signed in or not. */
function open(isIn: boolean) {
  const opened: string[] = [], counted: string[] = [];
  const checks = {
    isIn: async () => isIn,
    byTicket: async (c: { set(key: string, value: string): void; json(body: unknown, status: number): Response }, next: () => Promise<void>) => {
      if (!isIn) return c.json({ error: "Please sign in." }, 401);
      c.set("person", "ann");
      return next();
    },
  } as unknown as Parameters<typeof fileRoutes>[1];
  const limits = { stocks: async (person: string, symbols: string[]) => void counted.push(`${person} ${symbols}, ${opened.length} opened`) } as unknown as Parameters<typeof fileRoutes>[2];
  const ASSETS = { fetch: async (address: string) => {
    const { pathname } = new URL(address);
    opened.push(pathname);
    return pathname.includes("GONE") ? new Response(null, { status: 404 }) : new Response(pathname === "/n/current" ? `${NIGHT}\n` : pathname);
  } };
  const app = new Hono().route("/", fileRoutes({ ASSETS, ADDRESS }, checks, limits));
  return { opened, counted, ask: (path: string) => app.request(ADDRESS + path) };
}

test("a visitor gets the page for signing in, and no file at all", async () => {
  const { ask, opened } = open(false);
  assert.equal(await (await ask("/")).text(), "/sign-in.html");
  for (const path of ["/n/current", `/n/${NIGHT}/first`, `/n/${NIGHT}/stock/AAPL`]) assert.equal((await ask(path)).status, 401, path);
  assert.deepEqual(opened, ["/sign-in.html"]);
});

test("someone signed in gets the page and the night's files, zipped as they lie there and kept for good", async () => {
  const { ask, counted } = open(true);
  assert.equal(await (await ask("/")).text(), "/index.html");
  assert.equal(await (await ask("/n/current")).text(), NIGHT);
  const first = await ask(`/n/${NIGHT}/first`);
  assert.deepEqual(["content-encoding", "cache-control"].map((h) => first.headers.get(h)), ["gzip", "private, max-age=31536000, immutable"]);
  for (const path of ["stock/BRK.B", "index/%5EIXIC", "group/%5EG-SOFTWARE", "period/changeOver-4w", "weeks/%5EGSPC", "reports"]) {
    assert.equal(await (await ask(`/n/${NIGHT}/${path}`)).text(), `/n/${NIGHT}/${path}`);
  }
  assert.deepEqual(counted, ["ann BRK.B, 3 opened"], "counted before the file is opened");
  const gone = await ask(`/n/${NIGHT}/stock/GONE`);
  assert.deepEqual([gone.status, gone.headers.get("cache-control")], [404, "no-store"]);
});

test("the last closes of all stocks, and whatever isn't named, are given to nobody", async () => {
  const { ask, opened } = open(true);
  for (const path of ["known", "%6bnown", "stock/..%2fknown", "stock%2f..%2fknown", "stock/a/b", "period/..%5cknown", "period/%252e%252e", "index/..", "", "%zz", "current", "_headers"]) {
    assert.equal((await ask(`/n/${NIGHT}/${path}`)).status, 404, path);
  }
  for (const path of ["/n/first/known", "/n/x/first", "/n/2026-12-22/first"]) assert.equal((await ask(path)).status, 404, path);
  assert.deepEqual(opened, []);
});

const settings = JSON.parse(readFileSync("host/wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, "")) as {
  assets: { run_worker_first: string[]; html_handling: string }; triggers: { crons: string[] }; preview_urls: boolean;
};

test("the host's settings open the page's own files and nothing else", () => {
  const [all, ...open] = settings.assets.run_worker_first;
  assert.equal(all, "/*");
  const isOpen = (path: string) => open.some((rule) => new RegExp(`^${rule.slice(1).replace(/[.]/g, "\\.").replace("*", ".*")}$`).test(path));
  const page = ["main.js", "part-A1B2C3D4.js", "sign-in.js", "push.js", "page.css", ...readdirSync("src/web").filter(isServed)];
  assert.deepEqual(page.filter((f) => !isOpen(`/${f}`)), ["index.html"], "the page itself is only for those signed in");
  assert.deepEqual(["/n/current", `/n/${NIGHT}/first`, "/auth/me", "/api/own", "/", "/main.js.map", "/part-A.js/x", "/_headers"].filter(isOpen), []);
  assert.deepEqual([settings.preview_urls, settings.assets.html_handling], [false, "none"]);
  assert.ok(!isServed("main.js.map"));
});

test("the host's clock is the code's, and the entry has nothing but what the host takes", () => {
  assert.deepEqual(settings.triggers.crons, [EVERY_MINUTE, DAILY]);
  assert.deepEqual(Object.keys(entry), ["default"]);
});
