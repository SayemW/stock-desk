// What the host gives out: the page and a night's files, and to whom. And whether its settings fit the code.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { testD1 } from "./d1.ts";
import { gzipSync } from "node:zlib";
import { Hono } from "hono";
import { fileRoutes } from "../src/functions/files.ts";
import * as entry from "../src/functions/main.ts";
import { BUILD_START } from "../src/functions/build-start.ts";
import { DAILY, EVERY_MINUTE } from "../src/functions/timed.ts";
import { MOST_AT_ONCE, readFiles } from "../src/shared/several.ts";
import { HEADERS, isServed } from "../scripts/host-files.ts";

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
  // Each has only its own files, as the two Workers do.
  const files = (has: (path: string) => boolean) => ({ fetch: async (address: string) => {
    const { pathname } = new URL(address);
    opened.push(pathname);
    if (!has(pathname)) return new Response(null, { status: 404 });
    return pathname.includes("GONE") ? new Response(null, { status: 404 }) : new Response(pathname === "/n/current" ? `${NIGHT}\n` : pathname.includes("ZIP") ? gzipSync(pathname) : pathname, { status: pathname.includes("FAULT") ? 500 : 200 });
  } });
  const isNight = (path: string) => path.startsWith("/n/");
  const app = new Hono().route("/", fileRoutes({ ASSETS: files((path) => !isNight(path)), NIGHT: files(isNight), ADDRESS, DB: testD1().d1 }, checks, limits));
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

test("several stocks come in one answer, each counted before any is opened", async () => {
  const { ask, counted, opened } = open(true);
  const several = await ask(`/n/${NIGHT}/stocks/ZIP.A%2CGONE,ZIPB`);
  assert.equal(several.headers.get("cache-control"), "private, max-age=31536000, immutable");
  assert.deepEqual([...await readFiles(new Uint8Array(await several.arrayBuffer()))], [["ZIP.A", `/n/${NIGHT}/stock/ZIP.A`], ["GONE", null], ["ZIPB", `/n/${NIGHT}/stock/ZIPB`]]);
  assert.deepEqual(counted, ["ann ZIP.A,GONE,ZIPB, 0 opened"]);
  assert.equal(opened.length, 3);
  assert.equal((await ask(`/n/${NIGHT}/stocks/GONE`)).status, 404, "a night that's gone");
  assert.equal((await ask(`/n/${NIGHT}/stocks/ZIPA,FAULT`)).status, 500, "a fault isn't kept as a stock without a file");
  const many = Array.from({ length: MOST_AT_ONCE + 1 }, (_, i) => `A${i}`).join();
  for (const list of [many, "..%2fknown", "ZIPA,,", "known"]) assert.equal((await ask(`/n/${NIGHT}/stocks/${list}`)).status, 400, list);
  assert.equal((await open(false).ask(`/n/${NIGHT}/stocks/ZIPA`)).status, 401);
});

test("the last closes of all stocks, and whatever isn't named, are given to nobody", async () => {
  const { ask, opened } = open(true);
  for (const path of ["known", "%6bnown", "stock/..%2fknown", "stock%2f..%2fknown", "stock/a/b", "period/..%5cknown", "period/%252e%252e", "index/..", "", "%zz", "current", "_headers"]) {
    assert.equal((await ask(`/n/${NIGHT}/${path}`)).status, 404, path);
  }
  for (const path of ["/n/first/known", "/n/x/first", "/n/2026-12-22/first"]) assert.equal((await ask(path)).status, 404, path);
  assert.deepEqual(opened, []);
});

const read = (file: string) => JSON.parse(readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, "")) as unknown;
const settings = read("host/wrangler.jsonc") as {
  assets: { run_worker_first: string[]; html_handling: string }; triggers: { crons: string[] }; preview_urls: boolean;
  services: { binding: string; service: string }[]; compatibility_date: string;
};

test("the host's settings open the page's own files and nothing else", () => {
  const [all, ...open] = settings.assets.run_worker_first;
  assert.equal(all, "/*");
  const isOpen = (path: string) => open.some((rule) => new RegExp(`^${rule.slice(1).replace(/[.]/g, "\\.").replace("*", ".*")}$`).test(path));
  const page = ["main.js", "part-A1B2C3D4.js", "sign-in.js", "push.js", "stream.js", "page.css", "build.json", ...readdirSync("src/web").filter(isServed)];
  assert.deepEqual(page.filter((f) => !isOpen(`/${f}`)), ["index.html"], "the page itself is only for those signed in");
  assert.deepEqual(["/n/current", `/n/${NIGHT}/first`, "/auth/me", "/api/own", "/", "/main.js.map", "/part-A.js/x", "/_headers"].filter(isOpen), []);
  assert.deepEqual([settings.preview_urls, settings.assets.html_handling], [false, "none"]);
  assert.ok(!isServed("main.js.map"));
});

test("only the frame with Yahoo's stream may be held by a page, and only it may connect elsewhere", () => {
  const [all, frame] = HEADERS.split(/^(?=\/)/m) as [string, string];
  assert.match(all, /^\/\*\n.*frame-ancestors 'none'\n/);
  assert.doesNotMatch(all, /connect-src|wss:/);
  // Two of the same name would both hold: the first has to go.
  assert.match(frame, /^\/stream\.html\n {2}! Content-Security-Policy\n {2}! X-Frame-Options\n {2}Content-Security-Policy: default-src 'none';.* connect-src wss:\/\/streamer\.finance\.yahoo\.com;.* frame-ancestors 'self'; sandbox allow-scripts\n$/);
});

test("the host's clock is the code's, and the entry has nothing but what the host takes", () => {
  assert.deepEqual(settings.triggers.crons, [EVERY_MINUTE, DAILY, BUILD_START]);
  assert.deepEqual(Object.keys(entry), ["default"]);
});

test("the Worker with the night's files has no address and no code, and only the app's Worker is bound to it", () => {
  const { $schema, ...night } = read("host/night/wrangler.jsonc") as Record<string, unknown>;
  assert.ok($schema);
  // All of it: a route, a domain or an address added here would show every price to anybody.
  assert.deepEqual(night, {
    name: "stock-desk-night", compatibility_date: settings.compatibility_date, workers_dev: false, preview_urls: false,
    assets: { directory: "files", html_handling: "none", not_found_handling: "none" }, observability: { enabled: false },
  });
  assert.deepEqual(settings.services, [{ binding: "NIGHT", service: "stock-desk-night" }]);
  // The host lets one call start 32 Workers at most: itself, and maybe one for each file. The host's runtime here doesn't count them.
  assert.ok(1 + MOST_AT_ONCE <= 32, "so many stocks at once may fail on the host alone");
});

test("the tables only gain: the code from before still runs on them, so it can come back", () => {
  for (const folder of ["migrations", "migrations-past", "migrations-history"]) {
    for (const file of readdirSync(folder)) {
      const statements = readFileSync(`${folder}/${file}`, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);
      for (const one of statements) {
        assert.match(one, /^(CREATE (TABLE|(UNIQUE )?INDEX) |ALTER TABLE \w+ ADD COLUMN |INSERT INTO )/i, `${file}: ${one}`);
        // Code from before leaves a new column out when it writes a row.
        if (/^ALTER/i.test(one) && /NOT NULL/i.test(one)) assert.match(one, /DEFAULT/i, `${file}: ${one}`);
      }
    }
  }
});
