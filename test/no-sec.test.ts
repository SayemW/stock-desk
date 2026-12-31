import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

process.env.SEC = "0";
const { askSec, filingState } = await import("../src/server/sec.ts");
const { cached, db } = await import("../src/server/db.ts");
const { figures, numbers, row } = await import("../src/server/stock.ts");
const { lateSince, updatePublished } = await import("../src/server/published.ts");
const { refresh } = await import("../src/server/refresh.ts");
const { shortFigures } = await import("../src/shared/older-figures.ts");
const { history } = await import("../src/server/yahoo.ts");

const period = (end: string, eps: number) => ({ start: "", end, eps, sales: 100, epsChange: null, salesChange: null, margin: 10, epsDerived: false, salesDerived: false, announced: null });
const bars = { timestamp: [1766413800], meta: { exchangeTimezoneName: "America/New_York", regularMarketTime: 1766437200, symbol: "KO", currency: "USD" }, indicators: { quote: [{ open: [70], high: [71], low: [69], close: [70.5], volume: [1000] }], adjclose: [{ adjclose: [70.5] }] } };

/** The hosts of everything asked for. Only Yahoo's charts answer, and nothing is published. */
async function world(t: TestContext) {
  const hosts: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const { hostname, pathname } = new URL(url);
    hosts.push(hostname);
    return pathname.includes("/chart/") ? new Response(JSON.stringify({ chart: { result: [bars], error: null } })) : new Response("", { status: 404 });
  });
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "log", () => {});
  await cached("symbols:3", 3_600_000, async () => [{ symbol: "KO", name: "Coca-Cola Company (The)", exchange: "NYSE" }, { symbol: "NEW", name: "New Company", exchange: "NYSE" }]);
  return hosts;
}
const atSec = (hosts: readonly string[]) => hosts.filter((h) => h.endsWith("sec.gov"));

function store(day: string) {
  const company = { symbol: "KO", sic: "2080", industry: "Beverages", quarters: [period("2026-09-30", 0.8)], years: [period("2025-12-31", 3)], shares: 4e9, annual: {} };
  const older = shortFigures({ quarters: [period("2024-06-30", 0.5)], years: [] });
  db.prepare("INSERT OR REPLACE INTO companies (symbol, outcome, data, checked_at, older) VALUES ('KO', 'ok', ?, 1, ?)").run(JSON.stringify(company), JSON.stringify(older));
  db.prepare("INSERT OR REPLACE INTO published (id, day, built, kinds) VALUES (1, ?, ?, '[\"companies\"]')").run(day, `${day}T22:00:00Z`);
}

test("with SEC=0 a stock's figures are the published ones, older quarters included, and SEC isn't asked", async (t) => {
  const hosts = await world(t), prices = await history("KO");
  const before = await figures("KO", prices);
  assert.match(before.note!, /haven't been downloaded yet. The app tries again/);
  assert.equal(before.coming, true);
  await assert.rejects(numbers("KO"), /haven't been downloaded yet/, "rather than that SEC has none");
  const looking = updatePublished([]);
  assert.equal((await figures("KO", prices)).note, "Getting the company's figures…");
  await looking;
  store("2026-12-22");
  const found = await figures("KO", prices);
  assert.deepEqual([found.quarters.map((q) => [q.end, q.eps]), found.note, found.coming], [[["2024-06-30", 0.5], ["2026-09-30", 0.8]], null, undefined]);
  assert.equal((await row("KO")).description, "Beverages");
  assert.ok(await numbers("KO"));
  assert.match((await figures("NEW", prices)).note!, /no figures/);
  assert.equal(await numbers("NEW"), null);
  await assert.rejects(askSec("https://data.sec.gov/x"), /asks SEC for nothing/);
  await assert.rejects(filingState("KO"), /asks SEC for nothing/);
  assert.ok(hosts.length > 0);
  assert.deepEqual(atSec(hosts), []);
});

test("late figures stay in use, and the page can say so", async (t) => {
  const hosts = await world(t);
  store("2026-11-02");
  assert.equal(lateSince(Date.parse("2026-12-23T18:00:00Z")), "2026-11-02");
  await refresh();
  assert.ok(hosts.some((h) => h.endsWith("yahoo.com")), "the prices are still fetched");
  assert.deepEqual(atSec(hosts), []);
  assert.deepEqual(db.prepare("SELECT symbol, outcome, checked_at FROM companies").all().map((r) => ({ ...r })), [{ symbol: "KO", outcome: "ok", checked_at: 1 }], "no stock is looked for");
});
