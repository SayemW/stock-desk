// Whom the daily build asks SEC about, by made-up indexes and feeds: nobody with something new is left out, and where a list can't be trusted all are asked.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sec-lists-"));
const { db } = await import("../src/server/db.ts");
const { downloadCompanies, knownState } = await import("../src/server/companies.ts");
const { annualFigures } = await import("../src/server/financials.ts");
const { filedSince, inFeed, inIndex, isWorkday } = await import("../scripts/sec-lists.ts");
const { modeOf, whomToAsk } = await import("../scripts/sec-due.ts");

// Wednesday evening in New York; the index of the Tuesday is the newest.
const NOW = Date.parse("2026-12-23T22:20:00Z"), LAST = "2026-12-22";
type Row = [cik: number, form: string, filed: string];

const MANY: Row[] = Array.from({ length: 250 }, () => [999_999, "4", LAST]);
const index = (rows: Row[]) => ["Description: Daily Index", " ", "CIK|Company Name|Form Type|Date Filed|File Name", "-".repeat(80),
  ...rows.map(([cik, form, filed]) => `${cik}|A | B Inc|${form}|${filed.replaceAll("-", "")}|edgar/data/${cik}/0.txt`), ""].join("\n");
const feed = (rows: Row[], made = "2026-12-23T17:20:00-05:00") => `<feed><title>Latest Filings</title><updated>${made}</updated>\n${rows.map(([cik, form, filed]) =>
  `<entry>\n<title>${form} - Some (New) Corp (${String(cik).padStart(10, "0")}) (Filer)</title>\n<summary type="html">\n &lt;b&gt;Filed:&lt;/b&gt; ${filed} &lt;b&gt;AccNo:&lt;/b&gt; 0</summary>\n<updated>${filed}T12:00:00-05:00</updated>\n<category scheme="https://www.sec.gov/" label="form type" term="${form}"/>\n</entry>`).join("")}</feed>`;

interface Lists { indexes: Record<string, Row[]>; feeds: Record<string, Row[]> }
/** SEC's lists: each day's index, and the feed of each form in pages of a hundred. */
function sec({ indexes, feeds }: Lists) {
  const asked: string[] = [];
  return { asked, get: async (url: string) => {
    asked.push(url);
    if (url.endsWith("index.json")) return JSON.stringify({ directory: { item: Object.keys(indexes).map((d) => ({ name: `master.${d.replaceAll("-", "")}.idx` })) } });
    const [, y, m, d] = /master\.(\d{4})(\d\d)(\d\d)/.exec(url) ?? [];
    if (y) return index([...MANY, ...indexes[`${y}-${m}-${d}`]!]);
    const { type, start } = Object.fromEntries(new URL(url).searchParams);
    return feed((feeds[type!] ?? []).slice(Number(start), Number(start) + 100));
  } };
}

const QUIET: Lists = { indexes: { "2026-12-15": [], "2026-12-16": [], "2026-12-21": [], [LAST]: [[50, "8-K", LAST]] }, feeds: { "8-K": [[50, "8-K", LAST]] } };
const names = ["AAA", "BBB", "CCC", "DDD"], numbers: Record<string, number> = { AAA: 1, BBB: 2, CCC: 3, DDD: 4 };
const none = { eps: null, sales: null };
const record = async () => ({ quarters: [], years: [], annual: annualFigures({}, undefined), shares: 1, trailing: none, trailing5: none, annuals: [], counts: [] });

/** One evening: who was asked, what the log says, and each company's state afterwards. */
async function evening(lists: Lists, { mode = "on", latest = {}, tickers = numbers, now = NOW, round = true }: { round?: boolean; mode?: "on" | "compare"; latest?: Record<string, string>; tickers?: Record<string, number>; now?: number } = {}) {
  const asked: string[] = [], said: string[] = [], from = sec(lists);
  const { state, report } = await whomToAsk(names, mode, {
    get: from.get, tickers: async () => tickers, say: (line) => said.push(line), now, round,
    state: async (s) => { asked.push(s); return { cik: numbers[s]!, sic: "1", industry: "Tools", latest: latest[s] ?? "old 2026-11-01" }; },
  });
  await downloadCompanies(names, { source: { state, record, oldSplits: async () => [] }, each: 0, since: Date.now() + 1 });
  report();
  return { asked: asked.sort(), said: said.join("\n"), requests: from.asked.length };
}

/** All four looked at the evening before, DDD the longest ago, so that the round's turn is DDD's. */
beforeEach(() => {
  db.exec("DELETE FROM companies; DELETE FROM sec_asked; DELETE FROM cache");
  for (const s of names) {
    db.prepare("INSERT INTO cache VALUES (?, ?, 1)").run(`cik:2:${s}`, String(numbers[s]));
    db.prepare("INSERT INTO sec_asked VALUES (?, ?)").run(s, s === "DDD" ? 1 : 2);
  }
  store(names);
});
function store(symbols: string[], at = Date.parse("2026-12-22T22:30:00Z"), outcome = "ok") {
  for (const s of symbols) db.prepare("INSERT OR REPLACE INTO companies (symbol, outcome, filed, data, checked_at) VALUES (?, ?, '8 old 2026-11-01 []', ?, ?)")
    .run(s, outcome, JSON.stringify({ symbol: s, sic: "1", industry: "Tools", quarters: [], years: [] }), at);
}

test("on a quiet evening only the round is asked, and the others count as looked at", async () => {
  const { asked, said } = await evening(QUIET);
  assert.deepEqual(asked, ["DDD"]);
  assert.match(said, /since 2026-12-22: 0 of 4 companies to ask about, and 1 whose turn it is/);
  assert.match(said, /asked about 1 companies, 0 had something new. Not named by the lists: 0$/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM companies WHERE checked_at > ?").get(NOW - 1e9)!.n, 4);
  assert.deepEqual((await evening(QUIET)).asked, ["AAA"], "the next evening it's another's turn");
  const { asked: none, said: later } = await evening(QUIET, { round: false });
  assert.deepEqual(none, [], "a second look on a day has no round");
  assert.match(later, /0 of 4 companies to ask about, and 0 whose turn it is/);
});

test("a filing in the feed, one in the index, and a report that has settled are each asked about", async () => {
  const lists: Lists = {
    indexes: { ...QUIET.indexes, "2026-12-15": [[2, "10-Q", "2026-12-15"]], [LAST]: [[50, "8-K", LAST], [3, "8-K12B", LAST]] },
    feeds: { "8-K": [[1, "8-K", "2026-12-23"], [50, "8-K", LAST]] },
  };
  assert.deepEqual((await evening(lists)).asked, ["AAA", "BBB", "CCC", "DDD"]);
  const quieter: Lists = { indexes: { ...QUIET.indexes, "2026-12-15": [[2, "8-K", "2026-12-15"], [3, "10-Q/A", "2026-12-15"]] }, feeds: QUIET.feeds };
  store(names);
  db.exec("DELETE FROM cache WHERE key LIKE 'sec:index:%'");
  assert.equal((await evening(quieter)).asked.length, 1, "an old announcement and a corrected report change nothing");
});

test("one that failed, is new, was read the old way or has become another company's is asked about", async () => {
  store(["AAA"], NOW - 1e8, "failed");
  db.exec("DELETE FROM companies WHERE symbol = 'BBB'; UPDATE companies SET filed = '7 old 2026-11-01 []' WHERE symbol = 'CCC'");
  assert.deepEqual((await evening(QUIET)).asked, ["AAA", "BBB", "CCC", "DDD"]);
  store(names);
  assert.deepEqual((await evening(QUIET, { tickers: { ...numbers, BBB: 77 } })).asked, ["BBB", "AAA"].sort());
});

test("without a filing a new split still brings new figures, from what is known", async () => {
  db.prepare("INSERT INTO prices (symbol, outcome, fetched_at, splits, first_trade) VALUES ('AAA', 'ok', 1, ?, '2026-01-02')").run(JSON.stringify([{ date: "2026-12-23", ratio: 2 }]));
  const { asked } = await evening(QUIET);
  db.exec("DELETE FROM prices");
  assert.deepEqual(asked, ["DDD"]);
  assert.match(String(db.prepare("SELECT filed FROM companies WHERE symbol = 'AAA'").get()!.filed), /^8 old 2026-11-01 .*"ratio":2/);
  assert.equal(knownState("AAA")!.latest, "old 2026-11-01");
});

test("what a company had filed is asked anew, and not taken from the look before", async () => {
  const keep = () => db.exec(`INSERT OR REPLACE INTO cache VALUES ('submissions:5:1', '{}', ${NOW - 5 * 3_600_000}), ('submissions:5:2', '{}', ${NOW - 60_000})`);
  const kept = () => db.prepare("SELECT key FROM cache WHERE key LIKE 'submissions:%'").all().map((r) => r.key);
  keep();
  await evening(QUIET, { mode: "compare" });
  assert.equal(kept().length, 2, "a comparison changes nothing");
  await evening(QUIET);
  assert.deepEqual(kept(), ["submissions:5:2"]);
  keep();
  assert.match((await evening({ indexes: {}, feeds: {} })).said, /every company is asked about/);
  assert.deepEqual(kept(), ["submissions:5:2"], "also where the lists can't be used");
});

test("beside everybody asked, the log names whom the lists missed", async () => {
  const lists: Lists = { indexes: QUIET.indexes, feeds: { "8-K": [[1, "8-K", "2026-12-23"], [50, "8-K", LAST]] } };
  const { asked, said } = await evening(lists, { mode: "compare", latest: { AAA: "new 2026-11-01", CCC: "old 2026-12-23" } });
  assert.deepEqual(asked, names);
  assert.match(said, /asked about 4 companies, 2 had something new. Not named by the lists: 1 \(CCC\)/);
});

test("a list that can't be had or looks wrong has everybody asked, and an error's own words stay out of the log", async () => {
  const all = async (lists: Lists, why: RegExp, now = NOW) => {
    store(names);
    db.exec("DELETE FROM cache WHERE key LIKE 'sec:index:%'");
    const { asked, said } = await evening(lists, { now });
    assert.deepEqual(asked, names);
    assert.match(said, why);
  };
  await all({ indexes: {}, feeds: QUIET.feeds }, /there is no index since 2026-12-15/);
  await all({ indexes: QUIET.indexes, feeds: {} }, /feed of 8-K doesn't go back to 2026-12-22/);
  await all(QUIET, /feed isn't of this hour/, NOW + 3 * 3_600_000);
  const said: string[] = [];
  await whomToAsk(names, "on", { get: async () => { throw new Error("you@example.com"); }, tickers: async () => numbers, state: async () => null, say: (l) => said.push(l), now: NOW });
  assert.match(said.join(), /an error of its own/);
  assert.doesNotMatch(said.join(), /@/);
});

test("the lists are read in full: pages of a busy day, names with signs in them, a day without an index", async () => {
  const busy: Row[] = Array.from({ length: 230 }, (_, i) => [1000 + i, i % 2 ? "8-K" : "8-K/A", "2026-12-23"]);
  const from = sec({ indexes: { "2026-12-21": [], "2026-12-18": [[7, "10-K", "2026-12-18"]], [LAST]: [] }, feeds: { "8-K": [...busy, [50, "8-K", LAST]] } });
  const found = await filedSince("2026-12-18", "2026-12-23", { get: from.get, now: NOW });
  assert.equal(found.length, 116);
  assert.equal(from.asked.filter((u) => u.includes("type=8-K")).length, 3);
  assert.throws(() => inIndex("<html>busy</html>", LAST), /only 0 filings/);
  assert.throws(() => inFeed(feed([]).replace("</feed>", "<entry>else</entry></feed>"), NOW), /entry of another form/);
  assert.deepEqual([undefined, "", "yes", "on", "compare"].map(modeOf), ["off", "off", "off", "on", "compare"]);
});

test("a day without an index between two others has everybody asked if it matters, and a holiday doesn't", async () => {
  const lacking = async (indexes: Record<string, Row[]>) => {
    store(names, Date.parse("2026-12-21T22:30:00Z"));
    db.exec("DELETE FROM cache WHERE key LIKE 'sec:index:%'");
    return (await evening({ indexes, feeds: QUIET.feeds })).said;
  };
  const whole = { ...QUIET.indexes, "2026-12-14": [] };
  assert.match(await lacking(Object.fromEntries(Object.entries(whole).filter(([day]) => day !== "2026-12-21"))), /every company is asked about: there is no index of 2026-12-21/);
  assert.match(await lacking({ "2026-12-14": [], "2026-12-21": [], [LAST]: [] }), /no index of 2026-12-15/);
  assert.match(await lacking(whole), /0 of 4 companies/, "the 17th and 18th were read before, and settle later");
  assert.deepEqual(["2026-11-26", "2026-12-25", "2027-07-05", "2027-06-18", "2026-10-12", "2027-01-18", "2026-12-26"].map(isWorkday), Array(7).fill(false));
  assert.deepEqual(["2026-11-27", "2026-12-24", "2027-03-26", "2027-01-04", "2026-11-19", "2027-01-11"].map(isWorkday), Array(6).fill(true));
});

test("a job that has the splits and no prices asks Yahoo for nothing", async (t) => {
  const { FROM_SEC } = await import("../src/server/adjusted.ts");
  const asked = t.mock.method(globalThis, "fetch", async () => { throw new Error("refused"); });
  const splits = [{ date: "2026-12-23", ratio: 2 }], keep = db.prepare("INSERT INTO prices (symbol, outcome, fetched_at, splits, first_trade) VALUES (?, 'ok', 0, ?, '2026-01-02')");
  keep.run("AAA", JSON.stringify(splits));
  keep.run("BBB", "[]");
  assert.deepEqual([await FROM_SEC.splits("AAA"), await FROM_SEC.splits("BBB")], [splits, []]);
  assert.equal(asked.mock.callCount(), 0);
  await assert.rejects(FROM_SEC.splits("NEW"));
  assert.ok(asked.mock.callCount() > 0, "one that isn't known has to be asked for");
  db.exec("DELETE FROM prices");
});
