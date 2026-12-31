import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { problems, type DayFacts } from "../scripts/daily-check.ts";
import { farFrom, salesKnown, splitsGone, splitsKnown } from "../scripts/daily-changes.ts";
import { changesSince, checkDay, lastKnown, listedSince, newestFigures, withoutDay } from "../scripts/daily-facts.ts";
import { jsonFile, tableFile, withoutPrices } from "../scripts/daily-files.ts";
import { replaceable, surplus, unlike } from "../scripts/daily-releases.ts";

const whole: DayFacts = {
  session: "2026-12-22", indexDay: "2026-12-22", symbols: 5900, prices: { ok: 5890, none: 5, failed: 5 },
  companies: { ok: 4700, none: 1190, failed: 10 }, newest: { companies: 4200, eps: 3980, sales: 3700, waiting: 20 }, upToDate: 5880, partial: 0, rated: 3500,
};

test("a whole day passes, and each thing that can be wrong is named", () => {
  assert.deepEqual(problems(whole), []);
  // As on 23 December 2026, with 174 that didn't trade, and fewer still on a half day.
  for (const upToDate of [5710, 5600]) assert.deepEqual(problems({ ...whole, upToDate }), []);
  assert.match(problems({ ...whole, upToDate: 5500 }).join(), /Only 5500 of 5890/);
  const wrong: [Partial<DayFacts>, RegExp][] = [
    [{ indexDay: "2026-12-21" }, /S&P 500 ends on 2026-12-21/],
    [{ prices: { ok: 5000, none: 5, failed: 0 } }, /Prices: 895 of 5900 stocks weren't reached/],
    [{ prices: { ok: 5800, none: 5, failed: 95 } }, /Prices: 95 of 5900 stocks failed/],
    [{ companies: { ok: 100, none: 5800, failed: 0 } }, /Company figures: only 100/],
    [{ newest: { ...whole.newest, eps: 3000 } }, /Only 3000 of 4200 companies have earnings for a recent quarter/],
    [{ newest: { ...whole.newest, sales: 0 } }, /Only 0 of 4200 companies have sales/],
    [{ upToDate: 3000 }, /Only 3000 of 5890 stocks have prices for 2026-12-22/],
    [{ partial: 1 }, /still trading/],
    [{ rated: 0 }, /combined rating/],
  ];
  for (const [change, message] of wrong) assert.match(problems({ ...whole, ...change }).join("\n"), message);
});

test("a day that isn't whole stops the run", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE prices (symbol, outcome, bars); CREATE TABLE companies (symbol, outcome, filed, data)");
  const day = { session: "2026-12-22", symbols: ["A"], index: [], rankings: null };
  assert.throws(() => checkDay(db, day), /nothing is published:\n- Prices: 1 of 1 stocks weren't reached/);
});

/** Stored companies by symbol, each with its quarters. */
function stored(all: Record<string, object[] | null>, filed = "7 0000000001-26-000001 2026-11-05 []") {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE companies (symbol, filed, data)");
  for (const [symbol, quarters] of Object.entries(all)) db.prepare("INSERT INTO companies VALUES (?, ?, ?)").run(symbol, filed, quarters && JSON.stringify({ quarters }));
  return db;
}
const quarter = (end: string, eps: number | null, sales: number | null) => ({ start: "", end, eps, sales });

test("a stock listed since the release was made has no figures yet, and only a few can be so", () => {
  const db = new DatabaseSync(":memory:"), old = Array.from({ length: 300 }, (_, i) => `S${i}`);
  db.exec("CREATE TABLE companies (symbol TEXT PRIMARY KEY, outcome TEXT NOT NULL, filed TEXT, data TEXT, checked_at INTEGER NOT NULL, older TEXT)");
  db.exec("CREATE TABLE prices (symbol TEXT PRIMARY KEY, outcome TEXT, bars TEXT)");
  for (const symbol of old) db.prepare("INSERT INTO companies VALUES (?, 'ok', NULL, NULL, 1, NULL)").run(symbol);
  const reached = (symbols: string[]) => {
    try { checkDay(db, { session: "2026-12-23", symbols, index: [], rankings: null }); } catch (error) { return !/Company figures: \d+ of \d+ stocks weren't reached/.test((error as Error).message); }
  };
  // Three have left the list.
  const some = [...old.slice(3), "NEW1", "NEW2"], many = [...old, "A", "B", "C", "D"];
  assert.equal(reached(some), false);
  assert.throws(() => listedSince(db, many), /4 of 304 listed stocks aren't in the release/);
  assert.equal(reached(many), false);
  assert.deepEqual(listedSince(db, some), ["NEW1", "NEW2"]);
  assert.equal(reached(some), true);
  assert.deepEqual(db.prepare("SELECT outcome, data FROM companies WHERE symbol = 'NEW1'").all().map((row) => ({ ...row })), [{ outcome: "none", data: null }]);
  assert.deepEqual(listedSince(db, some), []);
});

test("of each company with quarterly reports the newest quarter with figures counts, if it's recent", () => {
  const all = {
    WHOLE: [quarter("2026-09-30", 1, 2)], RENAMED: [quarter("2026-06-30", 1, 2), quarter("2026-09-30", 1, null)],
    WAITING: [quarter("2026-09-30", 1, 2), quarter("2026-12-15", null, null)], STOPPED: [quarter("2024-06-30", 1, 2)], YEARLY: [], NONE: null,
  };
  const db = stored({ ...all, GONE: [quarter("2026-09-30", 1, 2)] }), wanted = new Set(Object.keys(all));
  assert.deepEqual(newestFigures(db, wanted, "2026-12-22"), { companies: 4, eps: 3, sales: 2, waiting: 1 });
  assert.equal(newestFigures(stored(all, "7   []"), wanted, "2026-12-22").companies, 0, "foreign ones report less often");
});

test("the log names who lost the newest earnings or sales since the day before", () => {
  const known = (all: Record<string, object[] | null>) => lastKnown(stored(all), new Set(["A", "B", "C", "NEW"]));
  const before = known({ A: [quarter("2026-06-30", 1, 2), quarter("2026-09-30", 1, 2)], B: [quarter("2026-09-30", 1, null)], C: [quarter("2026-09-30", 1, 2)] });
  const now = known({ A: [quarter("2026-06-30", 1, 2), quarter("2026-09-30", 1, null)], B: [quarter("2026-09-30", 1, null)], C: null, NEW: [quarter("2026-09-30", 1, 2)] });
  assert.equal(changesSince(before, now), "Companies that lost their newest earnings since the day before: 1 (C); their newest sales: 2 (A, C)");
  assert.equal(changesSince(before, before), "Companies that lost their newest earnings since the day before: 0; their newest sales: 0");
  const many = new Map(Array.from({ length: 30 }, (_, i) => [`S${i}`, { eps: "2026-09-30", sales: "" }]));
  assert.match(changesSince(many, new Map()), /before: 30 \(S0, .*S19, …\)/);
});

test("the log names companies whose past sales are suddenly far off", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE companies (symbol TEXT PRIMARY KEY, data TEXT)");
  const put = (symbol: string, ...sales: (number | null)[]) => db.prepare("INSERT OR REPLACE INTO companies VALUES (?, ?)")
    .run(symbol, JSON.stringify({ quarters: [], years: sales.map((val, i) => ({ start: `${2023 + i}-01-01`, end: `${2023 + i}-12-31`, sales: val })) }));
  const wanted = new Set(["A", "B", "C", "D"]);
  for (const symbol of ["A", "B", "C", "D", "OTHER"]) put(symbol, 100, 110);
  const before = salesKnown(db, wanted);
  assert.match(farFrom(before, before), /: 0$/);
  put("A", 100_000, 110);
  put("B", 90, null, 120);
  put("C", 100, 0);
  put("OTHER", 1, 1);
  assert.match(farFrom(before, salesKnown(db, wanted)), /: 2 \(A, C\)$/);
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

test("what is kept is emptied of prices also after a run that has fetched none", () => {
  const folder = mkdtempSync(join(tmpdir(), "keep-"));
  try {
    execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", "scripts/daily-keep.ts"], { env: { ...process.env, DATA_DIR: folder, PUBLISH_PRICES: "" }, stdio: "pipe" });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the log says which stocks lack the day, and shouts where many of them trade every day", () => {
  const days = ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"], bar = (time: string, volume = 100) => ({ time, open: 1, high: 1, low: 1, close: 1, volume });
  const whole = days.map((d) => bar(d)), late = whole.slice(0, -1), rare = late.toSpliced(2, 1), still = late.with(1, bar(days[1]!, 0));
  assert.deepEqual(withoutDay([["AAA", whole], ["BBB", late], ["CCC", rare], ["DDD", still], ["EEE", []]], "2026-12-23"), [
    "1 stocks have 2026-12-23, 4 don't: BBB, CCC, DDD, EEE", "1 of those traded on each of the 5 sessions before: BBB",
  ]);
  const many = Array.from({ length: 60 }, (_, i) => [`S${i}`, late] as const), [all, odd] = withoutDay(many, "2026-12-23");
  assert.match(all!, /^0 stocks have 2026-12-23, 60 don't: S0, .*, S49 …$/);
  assert.match(odd!, /^::warning::60 of those traded/);
});

test("the log names companies with a split less than the day before, and those whose prices came cut short", () => {
  const db = new DatabaseSync(":memory:"), wanted = new Set(["AA", "BB", "CC"]), all = [{ date: "2024-05-21", ratio: 0.1 }, { date: "2026-11-19", ratio: 0.25 }];
  db.exec("CREATE TABLE companies (symbol TEXT PRIMARY KEY, filed TEXT); CREATE TABLE prices (symbol TEXT PRIMARY KEY, bars TEXT, first_trade TEXT)");
  const read = (symbol: string, splits: object[]) => db.prepare("INSERT OR REPLACE INTO companies VALUES (?, ?)").run(symbol, `11 a 2026-11-01 ${JSON.stringify(splits)}`);
  for (const symbol of wanted) read(symbol, all);
  const before = splitsKnown(db, wanted), [day] = [{ time: "2026-12-23" }];
  assert.equal(splitsGone(db, before, splitsKnown(db, wanted)), "Companies with a split less than the day before: 0; with prices cut short: 0");
  read("AA", all.slice(1));
  // Found by its jump, and listed some days off from it later: the same one.
  read("BB", [all[0]!, { date: "2026-11-22", ratio: 0.25 }]);
  for (const [symbol, first] of [["AA", "2015-05-11"], ["BB", "2026-12-21"], ["ELSE", "2015-05-11"]] as const) db.prepare("INSERT INTO prices VALUES (?, ?, ?)").run(symbol, JSON.stringify([day]), first);
  assert.equal(splitsGone(db, before, splitsKnown(db, wanted)), "Companies with a split less than the day before: 1 (AA 2024-05-21, 1 days); with prices cut short: 1 (AA)");
});
