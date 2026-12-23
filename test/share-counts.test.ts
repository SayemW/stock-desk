import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import type { SymbolInfo } from "../src/shared/types.ts";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-"));
const { areCounted, downloadShareCounts, latestCount, unequalClasses, unlike, yahooShares } = await import("../src/server/share-counts.ts");
const { allCompanies } = await import("../src/server/companies.ts");
const { HttpError } = await import("../src/server/fetch.ts");
const { db } = await import("../src/server/db.ts");

const listed = (symbol: string, name = symbol, more: Partial<SymbolInfo> = {}): SymbolInfo => ({ symbol, name, exchange: "NYSE", ...more });
const NOW = Date.now();
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString().slice(0, 10);
const count = (shares: number, currency = "USD") => ({ shares, day: daysAgo(60), currency });

function company(symbol: string, shares: number | null, outcome = "ok") {
  db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at) VALUES (?, ?, 'x', ?, 1)")
    .run(symbol, outcome, outcome === "ok" ? JSON.stringify({ symbol, shares, quarters: [], years: [] }) : null);
}
function price(symbol: string, close: number, splits: { date: string; ratio: number }[] = []) {
  db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits) VALUES (?, 'ok', ?, 1, ?)")
    .run(symbol, JSON.stringify([{ time: daysAgo(1), close }]), JSON.stringify(splits));
}
const why = (symbol: string) => db.prepare("SELECT why FROM share_counts WHERE symbol = ?").get(symbol)?.why;

beforeEach(() => db.exec("DELETE FROM companies; DELETE FROM prices; DELETE FROM share_counts"));

test("the newest count is taken, quarterly or annual", () => {
  const entry = (asOfDate: string, raw: number) => ({ asOfDate, currencyCode: "EUR", reportedValue: { raw } });
  assert.deepEqual(latestCount({ timeseries: { result: [
    { meta: { type: ["annualOrdinarySharesNumber"] }, annualOrdinarySharesNumber: [entry("2025-12-31", 5), null] },
    { meta: { type: ["quarterlyOrdinarySharesNumber"] }, quarterlyOrdinarySharesNumber: [entry("2026-09-30", 7), entry("2026-06-30", 6)] },
  ] } }), { shares: 7, day: "2026-09-30", currency: "EUR" });
  assert.equal(latestCount({ timeseries: { result: [{ meta: { type: ["quarterlyOrdinarySharesNumber"] } }] } }), null);
});

test("what may be a receipt isn't counted", () => {
  assert.equal(unlike(listed("V", "Visa Inc.")), null);
  assert.equal(unlike(listed("RY", "Royal Bank Of Canada"), "CAD"), null);
  assert.equal(unlike(listed("SPOT", "Spotify Technology S.A.", { ordinary: true }), "EUR"), null);
  assert.equal(unlike(listed("TSM", "Taiwan Semiconductor", { receipt: true })), "receipt");
  // Listed as common stock, though each stands for ten, five, four or six shares.
  for (const [name, currency] of [["Toyota Motor Corporation", "JPY"], ["HSBC Holdings, plc.", "USD"], ["Diageo plc", "USD"], ["BP p.l.c.", "USD"],
    ["Prudential Public Limited Company", "USD"]] as const) {
    assert.equal(unlike(listed("X", name), currency), "maybe a receipt", name);
  }
});

test("classes at very different prices have no count, and those at about the same do", () => {
  const prices: Record<string, number> = { "BRK.A": 750_000, "BRK.B": 500, BELFA: 100, BELFB: 110, V: 300 };
  const symbols = [listed("BRK.A", "Berkshire Hathaway Inc."), listed("BRK.B", "Berkshire Hathaway Inc."), listed("BELFA", "Bel Fuse Inc."),
    listed("BELFB", "Bel Fuse Inc."), listed("V", "Visa Inc.")];
  assert.deepEqual([...unequalClasses(symbols, (s) => prices[s] ?? null)], ["BRK.A", "BRK.B"]);
});

test("Berkshire's count is in class A shares, and each class gets it on its own", async () => {
  const symbols = [listed("BRK.A", "Berkshire Hathaway Inc."), listed("BRK.B", "Berkshire Hathaway Inc."), listed("GEF", "Greif Inc."), listed("GEF.B", "Greif Inc.")];
  for (const [symbol, close] of [["BRK.A", 868_527], ["BRK.B", 577.74], ["GEF", 58], ["GEF.B", 85]] as const) {
    company(symbol, null);
    price(symbol, close);
  }
  await downloadShareCounts(symbols, { fetch: async () => count(1_418_900) });
  const found = new Map([...allCompanies(symbols.map((s) => s.symbol))].map((c) => [c.symbol, c.shares]));
  assert.deepEqual([...found], [["BRK.A", 1_418_900], ["BRK.B", 2_128_350_000], ["GEF", null], ["GEF.B", null]]);
  assert.equal(why("GEF"), "unequal classes");
});

test("only what SEC has no count for is asked, once a month, and SEC's own count stays", async () => {
  company("SEC", 10);
  company("GAP", null);
  company("FOREIGN", null, "none");
  company("DOWN", null, "failed");
  const symbols = ["SEC", "GAP", "FOREIGN", "DOWN", "NEVER"].map((s) => listed(s));
  const asked: string[] = [];
  const fetch = async (symbol: string) => (asked.push(symbol), symbol === "GAP" ? count(20) : null);
  assert.equal(await downloadShareCounts(symbols, { fetch }), 2);
  assert.equal(await downloadShareCounts(symbols, { fetch }), 0);
  assert.deepEqual(asked, ["GAP", "FOREIGN"]);
  assert.deepEqual([...allCompanies(["SEC", "GAP"])].map((c) => [c.symbol, c.shares]), [["GAP", 20], ["SEC", 10]]);
  assert.equal(why("FOREIGN"), "no count at Yahoo");
  await downloadShareCounts(symbols, { fetch, since: Date.now() + 1 });
  assert.equal(asked.length, 4);
});

test("a count from before the latest split isn't used, nor one over 500 days old", async () => {
  for (const s of ["OLD", "NEW"]) company(s, null);
  price("OLD", 1, [{ date: daysAgo(30), ratio: 0.1 }]);
  price("NEW", 1, [{ date: daysAgo(90), ratio: 0.1 }]);
  await downloadShareCounts([listed("OLD"), listed("NEW")], { fetch: async () => count(20) });
  assert.deepEqual([yahooShares("OLD"), yahooShares("NEW")], [null, 20]);
  assert.equal(yahooShares("NEW", undefined, NOW + 450 * 86_400_000), null);
  // On a past day only once its report was out.
  assert.deepEqual([yahooShares("NEW", daysAgo(20)), yahooShares("NEW", daysAgo(5))], [null, 20]);
});

test("a count smaller than a usual day's volume isn't believed", async () => {
  for (const [symbol, volume] of [["GROWN", 30], ["FINE", 10]] as const) {
    company(symbol, null);
    db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at) VALUES (?, 'ok', ?, 1)")
      .run(symbol, JSON.stringify([{ time: daysAgo(1), close: 1, volume }]));
  }
  await downloadShareCounts([listed("GROWN"), listed("FINE")], { fetch: async () => count(20) });
  assert.deepEqual([yahooShares("GROWN"), why("GROWN"), yahooShares("FINE")], [null, "more traded in a day", 20]);
});

test("a failure keeps the count there was, and a refusal ends the asking", async () => {
  for (const s of ["A", "B", "C"]) company(s, null);
  const symbols = ["A", "B", "C"].map((s) => listed(s));
  await downloadShareCounts(symbols, { fetch: async () => count(20) });
  let asked = 0;
  const failing = (status: number) => async () => { asked++; throw new HttpError(status, "no"); };
  assert.equal(await downloadShareCounts(symbols, { fetch: failing(500), since: Date.now() + 1 }), 0);
  assert.equal(await downloadShareCounts(symbols, { fetch: failing(429), since: Date.now() + 1 }), 0);
  assert.deepEqual([asked, yahooShares("A")], [4, 20]);
});

test("the counts are there once nearly all were asked for, with or without an answer", async () => {
  const symbols = Array.from({ length: 200 }, (_, i) => listed(`C${i}`)), names = symbols.map((s) => s.symbol);
  assert.ok(areCounted(names), "nothing to ask");
  for (const [i, name] of names.entries()) {
    company(name, i < 50 ? 10 : null);
    price(name, 20);
  }
  assert.ok(!areCounted(names));
  // Yahoo refuses on the way: those asked for stay, and the rest is still to come.
  let asked = 0;
  await downloadShareCounts(symbols, { fetch: async () => { if (++asked > 100) throw new HttpError(429, "too many"); return count(1e9); } });
  assert.ok(!areCounted(names));
  await downloadShareCounts(symbols, { fetch: async (symbol) => (symbol === "C199" ? Promise.reject(new Error("no answer")) : null) });
  assert.ok(areCounted(names), "one that failed holds up nobody");
  assert.ok(areCounted(names.slice(0, 50)));
});
