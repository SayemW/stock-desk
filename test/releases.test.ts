import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

const CONTACT = "nobody@example.com";
process.env.SEC_CONTACT = CONTACT;
const { exhibits, fiscalNumber, perhapsResults, quarterOf, resultsReleases } = await import("../src/server/releases.ts");
const { askSec } = await import("../src/server/sec.ts");
const { db } = await import("../src/server/db.ts");
const { csvLine } = await import("../scripts/releases-trial.ts");
const { COLUMNS, faults } = await import("../scripts/releases-check.ts");

beforeEach(() => void db.prepare("DELETE FROM cache").run());

test("results are of the last quarter that had ended, also if SEC's data doesn't have it yet", () => {
  const ends = ["2026-03-31", "2026-06-30"];
  assert.equal(quarterOf("2026-07-28", ends), "2026-06-30");
  assert.equal(quarterOf("2026-07-02", ends), "2026-03-31");
  assert.ok(Math.abs(Date.parse(quarterOf("2026-10-27", ends)!) - Date.parse("2026-09-30")) <= 2 * 86_400_000);
  assert.equal(quarterOf("2026-01-20", ends), null);
});

test("without results filed as such, the report itself and what was filed beside it may hold the release", () => {
  const filing = (accn: string, form: string, items: string, filed: string, end = filed) => ({ accn, form, items, filed, end });
  const report = filing("q2", "10-Q", "", "2026-08-04", "2026-06-30");
  const all = [report, filing("loan", "8-K", "1.01,9.01", "2026-08-05"), filing("vote", "8-K", "5.07", "2026-08-04"), filing("talk", "8-K", "7.01,9.01", "2026-08-20")];
  assert.deepEqual(perhapsResults(all, []), [{ accn: "loan", filed: "2026-08-05", perhaps: true }, { accn: "q2", filed: "2026-08-04", perhaps: true }]);
  // Results announced before the report or with it are enough; those of the quarter before aren't.
  assert.deepEqual(perhapsResults(all, [{ accn: "r", filed: "2026-07-28" }]), []);
  assert.equal(perhapsResults(all, [{ accn: "r", filed: "2026-05-05" }, { accn: "s", filed: "2026-11-02" }]).length, 2);
});

test("a quarter's number counts from the end of the fiscal year", () => {
  const years = [{ end: "2025-06-30" }];
  assert.deepEqual(["2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"].map((end) => fiscalNumber(end, years)), [1, 2, 3, 4, 1]);
  assert.deepEqual([fiscalNumber("2025-08-15", years), fiscalNumber("2025-09-30", [])], [null, null]);
});

const INDEX = `<table><tr><th>Seq</th><th>Description</th><th>Document</th><th>Type</th></tr>
  <tr><td>1</td><td>8-K</td><td><a href="/x">a8k.htm</a> iXBRL</td><td>8-K</td></tr>
  <tr><td>2</td><td>EX-99.1</td><td><a href="/x">release.htm</a></td><td>EX-99.1</td></tr>
  <tr><td>3</td><td>LOGO</td><td><a href="/x">logo.jpg</a></td><td>GRAPHIC</td></tr></table>`;

test("a filing's index leads to its exhibits", () => {
  assert.deepEqual(exhibits(INDEX, "https://www.sec.gov/f"), ["https://www.sec.gov/f/release.htm"]);
});

const RELEASE = `<table><tr><td></td><td colspan="2">Three Months Ended September 30,</td></tr><tr><td></td><td>2026</td><td>2025</td></tr>
  <tr><td>Diluted earnings per share</td><td>$ 4.00</td><td>$ 3.00</td></tr>
  <tr><td>Non-GAAP diluted EPS, "all in"</td><td>$ 5.20</td><td>$ 4.10</td></tr></table>`;
const eps = (year: number, val: number) => ({ start: `${year}-07-01`, end: `${year}-09-30`, val, form: "10-Q", filed: `${year}-11-05`, accn: `0-${year}` });

/** Yahoo with a split of 4 for 1 after the results, and SEC with one company. */
function pretend(t: TestContext) {
  const day = (d: string) => Date.parse(`${d}T14:30:00Z`) / 1000, times = [day("2026-12-01"), day("2026-12-02")], flat = [100, 100];
  const chart = { chart: { result: [{ meta: { symbol: "AAPL", exchangeTimezoneName: "America/New_York", currency: "USD" }, timestamp: times,
    events: { splits: { a: { date: day("2026-12-01"), numerator: 4, denominator: 1 } } },
    indicators: { quote: [{ open: flat, high: flat, low: flat, close: flat, volume: [1e6, 1e6] }], adjclose: [{ adjclose: flat }] } }] } };
  const recent = { form: ["8-K", "10-Q"], items: ["2.02,9.01", ""], accessionNumber: ["0000320193-26-000001", "0-2026"], filingDate: ["2026-10-29", "2026-11-05"], reportDate: ["2026-10-29", "2026-09-30"], primaryDocument: ["a.htm", "b.htm"], isInlineXBRL: [0, 0] };
  const answers: [RegExp, () => string][] = [
    [/finance\.yahoo/, () => JSON.stringify(chart)],
    [/company_tickers/, () => JSON.stringify({ 0: { cik_str: 320193, ticker: "AAPL" } })],
    [/submissions/, () => JSON.stringify({ tickers: ["AAPL"], sic: "", sicDescription: "", filings: { recent } })],
    [/companyfacts/, () => JSON.stringify({ facts: { "us-gaap": { EarningsPerShareDiluted: { units: { "USD/shares": [eps(2025, 3), eps(2026, 4)] } } } } })],
    [/-index\.htm$/, () => INDEX], [/release\.htm$/, () => RELEASE],
  ];
  const agents: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL, init?: { headers?: Record<string, string> }) => {
    agents.push(`${new URL(url).hostname} ${init?.headers?.["user-agent"] ?? ""}`);
    const found = answers.find(([test]) => test.test(String(url)));
    return new Response(found ? found[1]() : "", { status: found ? 200 : 404 });
  });
  return agents;
}

test("a company's release is found, checked and put on today's shares; its text and the address aren't kept", async (t) => {
  const agents = pretend(t);
  const rows = await resultsReleases("AAPL", 3, Date.parse("2026-12-22"));
  assert.deepEqual(rows.map(({ quarter, adjusted, official }) => ({ quarter, adjusted, official })),
    [{ quarter: "2026-09-30", adjusted: { now: 1.3, before: 1.025 }, official: { now: 1, before: 0.75 } }]);
  assert.equal(rows[0]!.filing, "https://www.sec.gov/Archives/edgar/data/320193/000032019326000001/0000320193-26-000001-index.htm");
  const csv = [COLUMNS.map(([name]) => name).join(","), ...rows.map(csvLine)].join("\n");
  assert.deepEqual(faults(csv), []);
  assert.match(csv, /Non-GAAP diluted EPS all in$/);
  assert.ok(agents.every((a) => a.includes(CONTACT) === /^(www|data)\.sec\.gov /.test(a)));
  const stored = db.prepare("SELECT key, value FROM cache").all().map((r) => `${r.key} ${r.value}`).join("\n");
  assert.ok(!stored.includes(CONTACT) && !stored.includes("all in"));
});

test("an error of the request itself doesn't show the contact address", async (t) => {
  t.mock.method(globalThis, "fetch", async (_: string, init: { headers: Record<string, string> }) => { throw new TypeError(`invalid header ${init.headers["user-agent"]}`); });
  await assert.rejects(askSec("https://www.sec.gov/x"), (error: Error) => error.message === "www.sec.gov couldn't be reached" && !error.cause);
});
