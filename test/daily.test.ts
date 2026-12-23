import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { problems, type DayFacts } from "../scripts/daily-check.ts";
import { checkDay, newestFigures } from "../scripts/daily-facts.ts";
import { jsonFile, tableFile, withoutPrices } from "../scripts/daily-files.ts";
import { replaceable, surplus, unlike } from "../scripts/daily-releases.ts";

const whole: DayFacts = {
  session: "2026-12-22", indexDay: "2026-12-22", symbols: 5900, prices: { ok: 5890, none: 5, failed: 5 },
  companies: { ok: 4700, none: 1190, failed: 10 }, newest: { companies: 4200, eps: 3900, sales: 3400 }, upToDate: 5880, partial: 0, rated: 3500,
};

test("a whole day passes, and each thing that can be wrong is named", () => {
  assert.deepEqual(problems(whole), []);
  const wrong: [Partial<DayFacts>, RegExp][] = [
    [{ indexDay: "2026-12-21" }, /S&P 500 ends on 2026-12-21/],
    [{ prices: { ok: 5000, none: 5, failed: 0 } }, /Prices: 895 of 5900 stocks weren't reached/],
    [{ prices: { ok: 5800, none: 5, failed: 95 } }, /Prices: 95 of 5900 stocks failed/],
    [{ companies: { ok: 100, none: 5800, failed: 0 } }, /Company figures: only 100/],
    [{ newest: { companies: 4200, eps: 3000, sales: 3400 } }, /Only 3000 of 4200 companies have earnings for a recent quarter/],
    [{ newest: { companies: 4200, eps: 3900, sales: 0 } }, /Only 0 of 4200 companies have sales/],
    [{ upToDate: 3000 }, /Only 3000 of 5890 stocks have prices for 2026-12-22/],
    [{ partial: 1 }, /still trading/],
    [{ rated: 0 }, /combined rating/],
  ];
  for (const [change, message] of wrong) assert.match(problems({ ...whole, ...change }).join("\n"), message);
});

test("a day that isn't whole stops the run", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE prices (symbol, outcome, bars); CREATE TABLE companies (symbol, outcome, data)");
  const day = { session: "2026-12-22", symbols: ["A"], index: [], rankings: null };
  assert.throws(() => checkDay(db, day), /nothing is published:\n- Prices: 1 of 1 stocks weren't reached/);
});

test("of each company the newest quarter with figures counts, if it's recent", () => {
  const db = new DatabaseSync(":memory:"), quarter = (end: string, eps: number | null, sales: number | null) => ({ start: "", end, eps, sales });
  db.exec("CREATE TABLE companies (symbol, data)");
  const keep = (symbol: string, ...quarters: object[]) => db.prepare("INSERT INTO companies VALUES (?, ?)").run(symbol, JSON.stringify({ quarters }));
  keep("WHOLE", quarter("2026-09-30", 1, 2));
  keep("RENAMED", quarter("2026-06-30", 1, 2), quarter("2026-09-30", 1, null));
  keep("ANNOUNCED", quarter("2026-09-30", 1, 2), quarter("2026-12-15", null, null));
  keep("STOPPED", quarter("2024-06-30", 1, 2));
  keep("YEARLY");
  keep("GONE", quarter("2026-09-30", 1, 2));
  db.exec("INSERT INTO companies VALUES ('NONE', NULL)");
  assert.deepEqual(newestFigures(db, new Set(["WHOLE", "RENAMED", "ANNOUNCED", "STOPPED", "YEARLY", "NONE"]), "2026-12-22"), { companies: 4, eps: 3, sales: 2 });
});

test("a table goes into a file of its own, with checksums that hold", async () => {
  const dir = mkdtempSync(join(tmpdir(), "daily-"));
  const db = new DatabaseSync(join(dir, "app.sqlite"));
  db.exec(`CREATE TABLE IF NOT EXISTS prices (symbol TEXT PRIMARY KEY, bars TEXT); ALTER TABLE prices ADD COLUMN splits TEXT;
    CREATE TABLE watchlists (name TEXT); INSERT INTO watchlists VALUES ('mine');
    INSERT INTO prices VALUES ('B', '[2]', NULL), ('A', '[1]', '[]'), ('GONE', '[3]', NULL)`);
  const file = await tableFile(db, "prices", ["A", "B"], dir);
  const packed = readFileSync(join(dir, file.name));
  const raw = gunzipSync(packed);
  const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
  assert.deepEqual(file, {
    kind: "prices", name: "prices.sqlite.gz", size: packed.length, sha256: sha(packed), rawSize: raw.length, rawSha256: sha(raw),
  });
  writeFileSync(join(dir, "copy.sqlite"), raw);
  const copy = new DatabaseSync(join(dir, "copy.sqlite"));
  assert.deepEqual(copy.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name), ["prices"]);
  assert.deepEqual(copy.prepare("SELECT symbol, bars FROM prices").all().map((r) => [r.symbol, r.bars]), [["A", "[1]"], ["B", "[2]"]]);
  assert.throws(() => copy.exec("INSERT INTO prices VALUES ('A', '', '')"), /UNIQUE/);
  assert.ok(!existsSync(join(dir, "prices.sqlite")));
  const ratings = await jsonFile("ratings", { day: "2026-12-22" }, dir);
  assert.equal(gunzipSync(readFileSync(join(dir, ratings.name))).toString(), '{"day":"2026-12-22"}');
});

test("a published day stays unless forced, and only old days of data are removed", () => {
  const releases = [{ tagName: "data-2026-12-22", isDraft: false }, { tagName: "data-2026-12-21", isDraft: true }, { tagName: "v1.0", isDraft: false }];
  assert.throws(() => replaceable(releases, "data-2026-12-22", false), /already published/);
  assert.equal(replaceable(releases, "data-2026-12-22", true), releases[0]);
  assert.equal(replaceable(releases, "data-2026-12-21", false), releases[1]);
  assert.equal(replaceable(releases, "data-2026-12-23", false), undefined);
  const days = Array.from({ length: 9 }, (_, i) => ({ tagName: `data-2026-12-0${i + 1}`, isDraft: false }));
  assert.deepEqual(surplus([...days, ...releases.slice(2)]).map((r) => r.tagName), ["data-2026-12-02", "data-2026-12-01"]);
});

test("an upload that arrived short or changed is noticed", () => {
  const file = { kind: "ratings", name: "ratings.json.gz", size: 5, sha256: "aa", rawSize: 9, rawSha256: "bb" } as const;
  const manifest = { name: "manifest.json", size: 1 };
  assert.deepEqual(unlike([file], [{ name: file.name, size: 5, digest: "sha256:aa" }, manifest]), []);
  assert.deepEqual(unlike([file], [{ name: file.name, size: 5, digest: "sha256:ab" }, manifest]), ["ratings.json.gz"]);
  assert.deepEqual(unlike([file], [{ name: file.name, size: 4 }]), ["ratings.json.gz", "manifest.json"]);
});

test("prices that aren't to be published leave nothing behind in the file that is kept", () => {
  const path = join(mkdtempSync(join(tmpdir(), "daily-")), "app.sqlite");
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL; CREATE TABLE prices (bars TEXT, dividends TEXT, splits TEXT, fetched_at INTEGER); CREATE TABLE cache (key TEXT, value TEXT);
    CREATE TABLE share_counts (why TEXT); INSERT INTO share_counts VALUES ('SECRETBARS');
    INSERT INTO prices VALUES ('SECRETBARS', 'SECRETBARS', '[2]', 9); INSERT INTO cache VALUES ('history:^GSPC', 'SECRETBARS'), ('cik:2:A', 'kept')`);
  withoutPrices(db);
  assert.ok(!readFileSync(path).includes("SECRETBARS") && !readFileSync(`${path}-wal`).includes("SECRETBARS"));
  assert.deepEqual({ ...db.prepare("SELECT * FROM prices").get() }, { bars: null, dividends: null, splits: "[2]", fetched_at: 0 });
  assert.equal(db.prepare("SELECT count(*) AS n FROM share_counts").get()!.n, 0);
  assert.deepEqual(db.prepare("SELECT value FROM cache").all().map((r) => r.value), ["kept"]);
});
