import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, beforeEach, test } from "node:test";
import { gzipSync } from "node:zlib";
import { MANIFESTS, type FileKind, type Manifest } from "../src/shared/manifest.ts";

const folder = mkdtempSync(join(tmpdir(), "stock-desk-"));
/** What the pretended GitHub answers, by path. */
const site = new Map<string, Buffer>();
const asked: string[] = [];
/** How many of the next requests it fails. */
let failing = 0;
const server = createServer((req, res) => {
  asked.push(req.url!);
  if (failing > 0) {
    failing--;
    return void res.writeHead(503).end();
  }
  const found = site.get(req.url!);
  res.writeHead(found ? 200 : 404).end(found);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
after(() => { server.close(); server.closeAllConnections(); });

process.env.DATA_DIR = folder;
process.env.PUBLISHED = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const { covered, lateSince, publishedRanks, publishedState, updatePublished } = await import("../src/server/published.ts");
const { stocksOf } = await import("../src/server/measures.ts");
const { openOn } = await import("../src/server/found-splits.ts");
const { allCompanies } = await import("../src/server/companies.ts");
const { adjustedOf } = await import("../src/server/adjusted.ts");
const { allBars } = await import("../src/server/bulk.ts");
const { db } = await import("../src/server/db.ts");
const { readLists } = await import("../src/server/watchlists.ts");

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
let files = 0;

const COMPANIES = "symbol TEXT PRIMARY KEY, outcome TEXT NOT NULL, filed TEXT, data TEXT, checked_at INTEGER NOT NULL";
const PRICES = "symbol TEXT PRIMARY KEY, outcome TEXT NOT NULL, bars TEXT, fetched_at INTEGER NOT NULL, splits TEXT, first_trade TEXT, dividends TEXT, reading TEXT";

function sqlite(table: string, columns: string, rows: (string | number | null)[][]): Buffer {
  const path = join(folder, `made-${files++}.sqlite`);
  const made = new DatabaseSync(path);
  made.exec(`CREATE TABLE ${table} (${columns})`);
  for (const row of rows) made.prepare(`INSERT INTO ${table} VALUES (${row.map(() => "?").join(", ")})`).run(...row);
  made.close();
  return readFileSync(path);
}

const company = (symbol: string, industry: string) => [symbol, "ok", "3 x", JSON.stringify({ symbol, industry }), 1];
const companies = (industry: string, symbols = ["AAA", "BBB"]) => sqlite("companies", COMPANIES, symbols.map((s) => company(s, industry)));
const bars = (close: number) => JSON.stringify([{ time: "2026-12-21", open: 1, high: 1, low: 1, close, volume: 1 }]);
const prices = (close: number) => sqlite("prices", PRICES, [["AAA", "ok", bars(close), 1, "[]", null, null, null]]);
const ratings = (combined: number, date = "2026-12-21") => Buffer.from(JSON.stringify({
  day: date,
  prices: { date, counts: {}, prior: [], ratings: { AAA: { months3: 1, months6: 1, months12: 1 } } },
  grades: { ranks: {}, counts: {}, unrated: {}, strength: { date, industry: {}, combined: { AAA: combined }, count: 1 } },
}));
/** As of an afternoon on which all builds here are recent. */
const combined = () => publishedRanks(Date.parse("2026-12-23T18:00:00Z"))?.grades?.strength?.combined.AAA;

function publish(day: string, contents: Partial<Record<FileKind, Buffer>>, change: (m: Manifest) => void = () => {}) {
  const manifest: Manifest = {
    format: 1, day, built: `${day}T22:00:00Z`, counts: { symbols: 2, prices: 1, companies: 2 }, failed: [],
    files: Object.entries(contents).map(([kind, raw]) => {
      const zipped = gzipSync(raw);
      const name = `${kind}-${day}.gz`;
      site.set(`/download/data/${name}`, zipped);
      return { kind: kind as FileKind, name, size: zipped.length, sha256: sha(zipped), rawSize: raw.length, rawSha256: sha(raw) };
    }),
  };
  change(manifest);
  for (const name of MANIFESTS) site.set(`/download/data/${name}`, Buffer.from(JSON.stringify(manifest)));
}

const industries = () => [...allCompanies(["AAA", "BBB", "CCC"])].map((c) => `${c.symbol} ${c.industry}`);

beforeEach(async () => {
  site.clear();
  db.exec("DELETE FROM published; DELETE FROM companies; DELETE FROM prices");
  publish("2026-12-21", { companies: companies("old"), prices: prices(10), ratings: ratings(1) });
  assert.equal(await updatePublished(), true);
  asked.length = 0;
});

function tidy() {
  assert.equal(existsSync(join(folder, "incoming")), false);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name GLOB '*_incoming' OR name GLOB '*_outgoing'").get()!.n, 0);
}

/** After a failure all of the day before is still in use, and nothing is left lying about. */
function unchanged() {
  assert.deepEqual(industries(), ["AAA old", "BBB old"]);
  assert.equal([...allBars(["AAA"])][0]![1][0]!.close, 10);
  assert.deepEqual([publishedState()!.day, combined()], ["2026-12-21", 1]);
  tidy();
}

test("a newer day replaces everything at once, and lists stay", async () => {
  const lists = readLists(db, 0);
  publish("2026-12-22", { companies: companies("new", ["BBB", "CCC"]), prices: prices(20), ratings: ratings(2) });
  assert.equal(await updatePublished(), true);
  assert.deepEqual(industries(), ["BBB new", "CCC new"]);
  assert.equal([...allBars(["AAA"])][0]![1][0]!.close, 20);
  assert.deepEqual([publishedState(), combined()],
    [{ day: "2026-12-22", built: "2026-12-22T22:00:00Z", kinds: ["companies", "prices", "ratings"] }, 2]);
  assert.deepEqual(readLists(db, 0), lists);
  tidy();
  // The keys came along: storing a company again must replace it.
  assert.throws(() => db.exec("INSERT INTO companies (symbol, outcome, checked_at) VALUES ('BBB', 'ok', 1)"), /UNIQUE/);
});

test("the groups' ranks go in and out with the published ratings, and an older build has none", async () => {
  const at = Date.parse("2026-12-23T18:00:00Z");
  assert.equal(publishedRanks(at)!.groups, undefined);
  const groups = { groups: [{ name: "Chips", rank: 1, before: 4 }], of: { AAA: 0 } };
  publish("2026-12-22", { companies: companies("new"), ratings: Buffer.from(JSON.stringify({ ...JSON.parse(String(ratings(2, "2026-12-22"))), groups })) });
  assert.equal(await updatePublished(), true);
  const found = publishedRanks(at)!;
  assert.deepEqual(found.groups!.get("AAA"), { name: "Chips", rankBefore: 4, group: { rank: 1, of: 1, stocks: 1, score: null } });
  const read = stocksOf(found, { stocks: new Map([["AAA", { symbol: "AAA", name: "", series: { time: ["2026-12-22"] }, values: {} } as never]]), snapshot: { asOf: null, updated: null } });
  assert.deepEqual(["groupName", "groupRank", "groupCount", "groupRankGain", "groupStocks", "groupReturn"].map((id) => read.value(0, id)), ["Chips", 1, 1, 3, 1, null]);
});

test("jumps that the build couldn't explain come along", async () => {
  const found = { splits: [], open: [{ symbol: "AAA", date: "2026-12-22", jump: 30, until: "9999-12-31" }] };
  publish("2026-12-22", { companies: companies("new"), ratings: Buffer.from(JSON.stringify({ ...JSON.parse(String(ratings(2))), found })) });
  assert.equal(await updatePublished(), true);
  assert.deepEqual(openOn("2026-12-22"), ["AAA"]);
});

test("adjusted earnings come along into their own table, and the ratings are kept without them", async () => {
  const quarter = ["2026-09-30", "2026-11-01", 1.5, 1.25, "https://www.sec.gov/Archives/edgar/data/1/2/x.htm"];
  const adjusted = { AAA: { asOf: "2026-12-22", splits: [], quarters: [quarter], older: [], years: [], growth: null } };
  publish("2026-12-22", { companies: companies("new"), ratings: Buffer.from(JSON.stringify({ ...JSON.parse(String(ratings(2))), adjusted })) });
  assert.equal(await updatePublished(), true);
  assert.deepEqual([adjustedOf("AAA")!.quarters[0]!.now, combined()], [1.5, 2]);
  assert.doesNotMatch(String(db.prepare("SELECT ratings FROM published").get()!.ratings), /adjusted/);
  // A later build that has none, as one from before: what is here stays.
  publish("2026-12-23", { companies: companies("newer"), ratings: ratings(3) });
  assert.equal(await updatePublished(), true);
  assert.equal(adjustedOf("AAA")!.quarters[0]!.now, 1.5);
});

test("the same build again costs one small request", async () => {
  assert.equal(await updatePublished(), false);
  assert.deepEqual(asked, ["/download/data/manifest.json"]);
});

test("a moment of trouble is waited out, a longer one changes nothing", async () => {
  publish("2026-12-22", next());
  failing = 3;
  assert.equal(await updatePublished([1, 1]), false);
  unchanged();
  failing = 2;
  assert.equal(await updatePublished([1, 1]), true);
  assert.equal(publishedState()!.day, "2026-12-22");
});

test("while one manifest is exchanged the other one is read, and an older one there changes nothing", async () => {
  const [first, spare] = MANIFESTS.map((name) => `/download/data/${name}`) as [string, string];
  const old = site.get(first)!;
  publish("2026-12-22", next());
  site.delete(first);
  assert.equal(await updatePublished([]), true);
  assert.deepEqual([publishedState()!.day, asked.slice(0, 2)], ["2026-12-22", [first, spare]]);
  site.set(first, old);
  assert.equal(await updatePublished([]), false);
  assert.equal(publishedState()!.day, "2026-12-22");
});

test("without either, a copy that has data keeps it, and one that never had any asks again", async () => {
  publish("2026-12-22", next());
  const there = new Map(site);
  site.clear();
  assert.equal(await updatePublished([1, 1]), false);
  unchanged();
  assert.equal(asked.length, 2, "asked once");
  db.exec("DELETE FROM published");
  const coming = updatePublished([1, 200]);
  setTimeout(() => { for (const [path, answer] of there) site.set(path, answer); }, 50);
  assert.equal(await coming, true);
  assert.equal(publishedState()!.day, "2026-12-22");
});

test("a day that was taken back goes from here too: the older one counts as built later", async () => {
  publish("2026-12-22", next());
  await updatePublished();
  publish("2026-12-21", { companies: companies("old"), prices: prices(10), ratings: ratings(1) }, (m) => { m.built = "2026-12-23T09:00:00Z"; });
  assert.equal(await updatePublished(), true);
  assert.deepEqual([publishedState()!.day, industries()], ["2026-12-21", ["AAA old", "BBB old"]]);
});

test("without published prices, our own stay", async () => {
  publish("2026-12-22", { companies: companies("new"), ratings: ratings(2) });
  assert.equal(await updatePublished(), true);
  assert.equal([...allBars(["AAA"])][0]![1][0]!.close, 10);
  assert.deepEqual(publishedState()!.kinds, ["companies", "ratings"]);
});

const next = () => ({ companies: companies("new"), prices: prices(20), ratings: ratings(2) });
const file = (m: Manifest, kind: FileKind) => m.files.find((f) => f.kind === kind)!;
const broken: Record<string, () => void> = {
  "a wrong checksum": () => publish("2026-12-22", next(), (m) => { file(m, "ratings").sha256 = "a".repeat(64); }),
  "a wrong checksum of the contents": () => publish("2026-12-22", next(), (m) => { file(m, "prices").rawSha256 = "a".repeat(64); }),
  "more inside than announced": () => publish("2026-12-22", next(), (m) => { file(m, "companies").rawSize = 100; }),
  "a file cut short": () => publish("2026-12-22", next(), (m) => { file(m, "companies").size += 1; }),
  "a missing file": () => { publish("2026-12-22", next()); site.delete("/download/data/prices-2026-12-22.gz"); },
  "fewer companies than announced": () => publish("2026-12-22", { ...next(), companies: companies("new", ["AAA"]) }),
  "far fewer companies than here": () => publish("2026-12-22", { ...next(), companies: companies("new", ["AAA"]) }, (m) => { m.counts.companies = 1; }),
  "a table without a column we need": () => publish("2026-12-22", { ...next(), prices: sqlite("prices", "symbol TEXT, outcome TEXT", [["AAA", "ok"]]) }),
  "ratings that aren't JSON": () => publish("2026-12-22", { ...next(), ratings: Buffer.from("{") }),
  "ratings without a combined one": () => publish("2026-12-22", { ...next(), ratings: Buffer.from('{"prices":{"ratings":{},"prior":[]},"grades":{"ranks":{}}}') }),
  "a format from the future": () => publish("2026-12-22", next(), (m) => { (m as { format: number }).format = 2; }),
  "no manifest": () => { site.clear(); },
};
for (const [name, breakIt] of Object.entries(broken)) {
  test(`${name} changes nothing`, async () => {
    breakIt();
    assert.equal(await updatePublished(), false);
    unchanged();
  });
}

test("a swap waits for whoever is reading, who sees one day to the end", async () => {
  publish("2026-12-22", next());
  const reader = allCompanies(["AAA", "BBB"]);
  const first = reader.next().value!;
  const update = updatePublished();
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(publishedState()!.day, "2026-12-21");
  assert.deepEqual([first.industry, ...[...reader].map((c) => c.industry)], ["old", "old"]);
  assert.equal(await update, true);
  assert.deepEqual(industries(), ["AAA new", "BBB new"]);
});

test("a missed build or two don't start our own download", () => {
  const at = (day: string) => Date.parse(`${day}T18:00:00Z`);
  assert.equal(covered("companies", at("2026-12-22")), true);
  // At 13:00 in New York the newest build due is the day before's: on the 24th the 23rd's, two after ours.
  assert.equal(covered("companies", at("2026-12-24")), true);
  assert.equal(covered("companies", at("2026-12-28")), false);
  // It says so after the first missed one, and no longer once our own download takes over.
  assert.deepEqual(["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"].map((d) => lateSince(at(d))), [null, "2026-12-21", "2026-12-21", null]);
  db.exec(`UPDATE published SET kinds = '["ratings"]'`);
  assert.equal(covered("companies", at("2026-12-22")), false);
});

test("published ratings that are too old aren't used", () => {
  assert.equal(combined(), 1);
  assert.equal(publishedRanks(Date.parse("2026-12-29T18:00:00Z")), null);
});

test("the tables that took the others' place have what the stocks are counted by, too", () => {
  for (const table of ["prices", "companies"]) {
    assert.equal(db.prepare(`PRAGMA index_list(${table})`).all().filter((i) => String(i.name).startsWith(`${table}_counted`)).length, 1, table);
  }
});
