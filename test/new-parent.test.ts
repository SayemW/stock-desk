// A company that gets a new parent, with SEC made up: its ticker is with neither for a while, and the new one has no accounts at first.
import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

process.env.SEC_CONTACT = "nobody@example.com";
const { allCompanies, downloadCompanies } = await import("../src/server/companies.ts");
const { db } = await import("../src/server/db.ts");
const { allAnnouncements } = await import("../src/server/releases.ts");
const { underFormer } = await import("../src/server/sec.ts");

const OLD = 11, NEW = 22, NAMESAKE = 33, DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
/** Ends of quarters, newest first; the first is only in the new parent's own report. */
const [q0, q1, q2, q3, q4, q5] = [10, 101, 192, 283, 374, 465].map(ago) as [string, string, string, string, string, string];
const CHANGED = ago(20);

interface Filed { form: string; day: string; end?: string; items?: string }
interface Company { tickers: string[]; filed: Filed[]; facts?: object }
const asSec = ({ tickers, filed }: Company, cik: number) => ({ tickers, sic: "5140", sicDescription: "Groceries", filings: { recent: {
  form: filed.map((f) => f.form), filingDate: filed.map((f) => f.day), reportDate: filed.map((f) => f.end ?? ""), items: filed.map((f) => f.items ?? ""),
  accessionNumber: filed.map((f) => `${cik}-${f.day}`), primaryDocument: filed.map(() => "x.htm"), isInlineXBRL: filed.map(() => 0),
} } });

/** Sales, earnings per share and assets of some quarters, as one report has them. */
const accounts = (accn: string, day: string, quarters: [string, number][]) => {
  const of = (start: boolean, by: number) => quarters.map(([end, val]) => ({ ...(start && { start: new Date(Date.parse(end) - 90 * DAY).toISOString().slice(0, 10) }), end, val: val * by, accn, filed: day, form: "10-Q" }));
  return { facts: { "us-gaap": { Revenues: { units: { USD: of(true, 1e6) } }, EarningsPerShareDiluted: { units: { "USD/shares": of(true, 0.1) } }, Assets: { units: { USD: of(false, 1e7) } } } } };
};
const RESULTS = { form: "8-K", items: "2.02,9.01" };
const old = (): Company => ({ tickers: [], filed: [{ ...RESULTS, day: ago(60) }, { form: "10-Q", day: ago(58), end: q1 }, { ...RESULTS, day: ago(150) }], facts: accounts(`${OLD}-${ago(58)}`, ago(58), [[q1, 13], [q2, 12], [q3, 11], [q4, 10], [q5, 9]]) });
const fresh = (): Company => ({ tickers: [], filed: [{ form: "8-K12B", day: CHANGED, items: "3.03,8.01" }] });

let named: number[] = [];
function sec(t: TestContext, companies: Record<number, Company>, inFrames = Object.keys(companies).map(Number)) {
  named = inFrames;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const cik = Number(/CIK(\d{10})/.exec(url)?.[1]), json = (data: unknown) => new Response(JSON.stringify(data));
    if (url.includes("company_tickers")) return json(Object.fromEntries(Object.entries(companies).flatMap(([c, { tickers }]) => tickers.map((ticker) => [c, { cik_str: Number(c), ticker }]))));
    if (url.includes("/frames/")) return json({ data: inFrames.map((c) => ({ cik: c, entityName: c === NEW ? "GROCER HOLDINGS CORP" : "GROCER CORP", accn: "x" })) });
    if (url.includes("/submissions/") && companies[cik]) return json(asSec(companies[cik], cik));
    if (url.includes("/companyfacts/") && companies[cik]?.facts) return json(companies[cik].facts);
    return new Response("", { status: 404 });
  });
}

const keep = (key: string, value: unknown) => void db.prepare("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)").run(key, JSON.stringify(value), Date.now());

/** One night's build, a week after the last: the number is looked up anew. */
async function night() {
  db.exec("DELETE FROM cache WHERE key NOT LIKE 'symbols:%'; UPDATE companies SET checked_at = 0");
  underFormer.clear();
  keep("sec:filers:3", { grocer: named });
  await downloadCompanies(["GRO"], { each: 0, pause: 0 });
  return [...allCompanies(["GRO"])].flatMap((c) => c.quarters.map((q) => q.eps));
}
/** Another night, so many days after the last. */
async function later(days: number) {
  db.prepare("UPDATE cache SET fetched_at = fetched_at - ? WHERE key NOT LIKE 'symbols:%'").run(days * DAY);
  db.exec("UPDATE companies SET checked_at = 0");
  keep("sec:filers:3", { grocer: named });
  await downloadCompanies(["GRO"], { each: 0, pause: 0 });
  return [...allCompanies(["GRO"])].flatMap((c) => c.quarters.map((q) => q.eps));
}
const FIVE = [0.9, 1, 1.1, 1.2, 1.3];

beforeEach(() => {
  db.exec("DELETE FROM cache; DELETE FROM companies");
  keep("symbols:3", [{ symbol: "GRO", name: "Grocer Corporation", exchange: "NYSE" }]);
});

test("a company keeps its figures from the day it gets a new parent until the parent's first report", async (t) => {
  sec(t, { [OLD]: { ...old(), tickers: ["GRO"] } });
  assert.deepEqual([await night(), [...underFormer]], [FIVE, []], "found by its ticker");
  t.mock.restoreAll();

  sec(t, { [OLD]: old(), [NEW]: fresh() }, [OLD]);
  assert.deepEqual([await night(), [...underFormer]], [FIVE, [["GRO", OLD]]], "the ticker is with neither");
  t.mock.restoreAll();

  // Neither the number of shares, from the cover of some paper, nor what an empty company had before the change are the parent's figures.
  const shares = { facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: CHANGED, val: 5e6, accn: "c", filed: CHANGED, form: "8-K12B" }] } } } } };
  const usd = (end: string, val: number) => ({ units: { USD: [{ end, val, accn: "s", filed: ago(30), form: "S-4" }] } });
  const empty = { facts: { "us-gaap": { Assets: usd(q1, 100), Revenues: { units: { USD: [{ start: q2, end: q1, val: 0, accn: "s", filed: ago(30), form: "S-4" }] } } } } };
  for (const facts of [shares, empty, undefined]) {
    // Each from what the night before left. Without a new filing nothing would be read.
    db.exec("UPDATE companies SET filed = 'before'");
    sec(t, { [OLD]: old(), [NEW]: { ...fresh(), tickers: ["GRO"], ...(facts && { facts }) } }, [OLD]);
    assert.deepEqual([await night(), [...underFormer]], [FIVE, [["GRO", OLD]]], "the new one has the ticker, and no accounts");
    t.mock.restoreAll();
  }

  const report = accounts(`${NEW}-${ago(0)}`, ago(0), [[q0, 14], [q4, 10], [q1, 13]]);
  sec(t, { [OLD]: old(), [NEW]: { tickers: ["GRO"], filed: [{ ...RESULTS, day: ago(1) }, ...fresh().filed], facts: report } });
  assert.deepEqual([await night(), [...underFormer]], [[...FIVE, 1.4], []], "its first report agrees with the old one's");
});

test("a number without a ticker is looked for again the next day, one with a ticker after a week", async (t) => {
  sec(t, { [OLD]: old(), [NEW]: fresh() }, [OLD]);
  assert.deepEqual(await night(), FIVE);
  t.mock.restoreAll();
  const report = accounts(`${NEW}-${ago(0)}`, ago(0), [[q0, 14], [q4, 10], [q1, 13]]), reported = { tickers: ["GRO"], filed: [{ ...RESULTS, day: ago(1) }, ...fresh().filed], facts: report };
  sec(t, { [OLD]: old(), [NEW]: reported }, [OLD]);
  assert.deepEqual(await later(1), [...FIVE, 1.4]);
  const asked = () => (fetch as unknown as { mock: { calls: { arguments: [string] }[] } }).mock.calls.filter((c) => c.arguments[0].includes("company_tickers")).length, before = asked();
  await later(5);
  assert.equal(asked(), before);
});

test("the new parent is taken once it announces results, though the ticker is with neither still", async (t) => {
  const report = accounts(`${NEW}-${ago(0)}`, ago(0), [[q0, 14], [q4, 10], [q1, 13]]);
  sec(t, { [OLD]: old(), [NEW]: { ...fresh(), filed: [{ ...RESULTS, day: ago(1) }, ...fresh().filed], facts: report } });
  assert.deepEqual([await night(), [...underFormer]], [[...FIVE, 1.4], [["GRO", NEW]]]);
});

test("a company of the name isn't taken with a ticker of its own, without results of late, or beside another", async (t) => {
  const silent = { ...old(), filed: [{ form: "10-Q", day: ago(58), end: q1 }, { ...RESULTS, day: ago(300) }] };
  const cases: Record<number, Company>[] = [{ [OLD]: { ...old(), tickers: ["OTHER"] } }, { [OLD]: silent }, { [OLD]: old(), [NAMESAKE]: old() }];
  for (const companies of cases) {
    sec(t, companies);
    assert.deepEqual(await night(), []);
    t.mock.restoreAll();
    sec(t, { ...companies, [NEW]: { ...fresh(), tickers: ["GRO"] } }, Object.keys(companies).map(Number));
    assert.deepEqual(await night(), [], "nor for a new parent without accounts");
    t.mock.restoreAll();
  }
});

test("the old company's releases go on counting, under its own number", async (t) => {
  sec(t, { [OLD]: old(), [NEW]: { ...fresh(), tickers: ["GRO"] } }, [OLD]);
  assert.deepEqual(await allAnnouncements(NEW, "GRO", Date.now()), [ago(60), ago(150)].map((day) => ({ accn: `${OLD}-${day}`, filed: day, cik: OLD })));
  assert.deepEqual((await allAnnouncements(NEW, "GRO", Date.now(), 100)).map((f) => f.filed), [ago(60)]);
});

test("a company whose ticker is gone at SEC for some days, and that nothing else is found for, keeps its number", async (t) => {
  // From abroad, say: no results by 8-K.
  const abroad = (tickers: string[]): Company => ({ ...old(), tickers, filed: [{ form: "10-Q", day: ago(58), end: q1 }] });
  sec(t, { [OLD]: abroad(["GRO"]) });
  assert.deepEqual(await night(), FIVE);
  for (const [days, tickers, there] of [[1, [], FIVE], [1, [], FIVE], [6, [], []], [1, ["GRO"], FIVE]] as [number, string[], number[]][]) {
    t.mock.restoreAll();
    sec(t, { [OLD]: abroad(tickers) });
    assert.deepEqual(await later(days), there, there.length ? undefined : "after a week it's gone, as before");
  }
});
