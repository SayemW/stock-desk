import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { Read } from "../src/server/release-growth.ts";
import { releaseEps, type Pair } from "../src/shared/release-eps.ts";
import { faults, GROWTH_COLUMNS, summary } from "../scripts/releases-check.ts";

process.env.SEC_CONTACT = "nobody@example.com";
const { adjustedGrowth, growthFrom, REACH } = await import("../src/server/release-growth.ts");
const { growthLine } = await import("../scripts/releases-growth.ts");

/** Releases by "day months"; a third entry is the row's label. */
const releases = (given: Record<string, [now: number | null, before: number | null, label?: string]>): Read => async (day, months) => {
  const key = Object.keys(given).find((k) => k.endsWith(` ${months}`) && Math.abs(Date.parse(k.slice(0, 10)) - Date.parse(day)) <= 11 * 86_400_000);
  if (!key) return null;
  const [now, before, label = "Adjusted diluted EPS"] = given[key]!;
  return { end: key.slice(0, 10), pair: { now, before }, filing: `https://www.sec.gov/Archives/edgar/data/1/${key.slice(0, 10)}`, how: label };
};

const YEARS = { "2025-12-31 12": [4, 3.5], "2022-12-31 12": [2, 1.8] } as const;
const NINE = { "2026-09-30 9": [3.6, 2.9], "2023-09-30 9": [1.7, 1.4] } as const;
const some = (...of: object[]) => releases(Object.assign({}, ...of));

test("the last four quarters are the last year, and this year so far in place of the same months before", async () => {
  const { quarters, year, filings, how } = await growthFrom(some(YEARS, NINE), "2026-09-30", 3);
  assert.deepEqual(quarters, { end: "2026-09-30", now: 4.7, then: 2.3 });
  assert.deepEqual(year, { end: "2025-12-31", now: 4, then: 2 });
  assert.equal(filings.length, 4);
  assert.equal(how, "four quarters: Adjusted diluted EPS; year: Adjusted diluted EPS");
});

test("with a fourth quarter as the newest, the year is enough", async () => {
  const { quarters, year, filings } = await growthFrom(some(YEARS), "2025-12-31", 4);
  assert.deepEqual([quarters, year], [{ end: "2025-12-31", now: 4, then: 2 }, { end: "2025-12-31", now: 4, then: 2 }]);
  assert.equal(filings.length, 2);
});

test("without the months so far the quarters are added up, but only if all are there with both sides", async () => {
  const each = { "2026-03-31 3": [1, 0.9], "2026-06-30 3": [1.2, 1], "2026-09-30 3": [1.4, 1] };
  const nine = { "2026-09-30 9": [null, null, "not sure: several adjusted figures"], "2023-09-30 9": NINE["2023-09-30 9"] };
  const found = await growthFrom(some(YEARS, nine, each), "2026-09-30", 3);
  assert.deepEqual(found.quarters, { end: "2026-09-30", now: 4.7, then: 2.3 });
  assert.match(found.how, /^four quarters: quarters added up; Adjusted diluted EPS;/);
  const gap = await growthFrom(some(YEARS, nine, { ...each, "2026-06-30 3": [1.2, null] }), "2026-09-30", 3);
  assert.deepEqual([gap.quarters.now, gap.quarters.then, gap.year.now], [null, null, 4]);
  assert.match(gap.how, /^four quarters: none; 9 months to 2026-09-30: not sure: several adjusted figures; year:/);
});

test("adjusted at one end only gives nothing", async () => {
  const { quarters, year, filings, how } = await growthFrom(some({ "2025-12-31 12": YEARS["2025-12-31 12"] }, NINE), "2026-09-30", 3);
  assert.deepEqual([quarters.now, quarters.then, year.now, year.then], [null, null, null, null]);
  assert.deepEqual(filings, []);
  assert.match(how, /year: none; 12 months to \d{4}-\d\d-\d\d: no release$/);
});

test("a loss at the start is said, and a label with other words; a loss instead of earnings isn't another label", async () => {
  const loss = await growthFrom(some(YEARS, { "2022-12-31 12": [-1, -2, "Adjusted net loss per share - basic and diluted"] }), "2025-12-31", 4);
  assert.deepEqual([loss.quarters.then, loss.how.split("; ")[0]], [-1, "four quarters: no profit three years before"]);
  assert.ok(!loss.how.includes("labels differ"));
  const other = await growthFrom(some(YEARS, { "2022-12-31 12": [2, 1, "Adjusted EPS excluding stock compensation"] }), "2025-12-31", 4);
  assert.equal(other.how, "four quarters: labels differ; Adjusted diluted EPS; Adjusted EPS excluding stock compensation");
});

test("the reader takes the longer period when it's asked for, and never twelve months that end with another quarter", () => {
  const row = (cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  const html = (longer: string) => `<table><tr><td></td><td colspan="2">Three Months Ended September 30,</td><td colspan="2">${longer}</td></tr>
    ${row(["", "2026", "2025", "2026", "2025"])}${row(["Diluted EPS", "0.40", "0.30", "1.10", "0.90"])}${row(["Adjusted diluted EPS", "0.52", "0.41", "1.55", "1.20"])}</table>`;
  const read = (longer: string, months?: number): Pair => releaseEps(html(longer), { end: "2026-09-30", official: { now: null, before: null }, ...(months && { months }) }).adjusted;
  const NONE = { now: null, before: null };
  assert.deepEqual(read("Nine Months Ended September 30,", 9), { now: 1.55, before: 1.2 });
  assert.deepEqual(read("39 Weeks Ended September 30,", 9), { now: 1.55, before: 1.2 });
  assert.deepEqual(read("Year-to-date September 30,", 9), { now: 1.55, before: 1.2 });
  assert.deepEqual(read("Nine Months Ended September 30,"), { now: 0.52, before: 0.41 });
  assert.deepEqual(read("Twelve Months Ended September 30,", 9), NONE);
  assert.deepEqual(read("Fiscal year-to-date September 30,", 9), { now: 1.55, before: 1.2 });
  assert.deepEqual(read("Fiscal Year September 30,", 9), NONE);
  assert.deepEqual(read("Trailing Twelve Months Ended September 30,", 12), NONE);
});

const INDEX = `<table><tr><td>2</td><td><a href="/x">release.htm</a></td><td>EX-99.1</td></tr></table>`;
const release = (heading: string, year: number, adjusted: string[]) => `<table><tr><td></td><td colspan="2">${heading}</td></tr>
  <tr><td></td><td>${year}</td><td>${year - 1}</td></tr><tr><td>Adjusted diluted EPS</td><td>$ ${adjusted[0]}</td><td>$ ${adjusted[1]}</td></tr></table>`;

/** SEC with one company, whose filings of three years ago are on an older page, and Yahoo with a split of 2 for 1 since then. */
function pretend(t: TestContext) {
  const day = (d: string) => Date.parse(`${d}T14:30:00Z`) / 1000, flat = [100, 100];
  const chart = { chart: { result: [{ meta: { symbol: "AAPL", exchangeTimezoneName: "America/New_York", currency: "USD" }, timestamp: [day("2024-06-03"), day("2026-12-02")],
    events: { splits: { a: { date: day("2024-06-03"), numerator: 2, denominator: 1 } } },
    indicators: { quote: [{ open: flat, high: flat, low: flat, close: flat, volume: [1e6, 1e6] }], adjclose: [{ adjclose: flat }] } }] } };
  const page = (...filed: string[]) => ({ form: filed.map(() => "8-K"), items: filed.map(() => "2.02,9.01"), accessionNumber: filed.map((d) => `0-${d.replaceAll("-", "")}`), filingDate: filed, reportDate: filed });
  const eps = [2022, 2023, 2024, 2025, 2026].flatMap((y) => ["03-31", "06-30", "09-30", "12-31"].filter((d) => y < 2026 || d !== "12-31").map((d) =>
    ({ start: d === "12-31" ? `${y}-01-01` : `${y}-${String(Number(d.slice(0, 2)) - 2).padStart(2, "0")}-01`, end: `${y}-${d}`, val: d === "12-31" ? 4 : 1, form: d === "12-31" ? "10-K" : "10-Q", filed: `${d === "12-31" ? y + 1 : y}-${d === "12-31" ? "02" : String(Number(d.slice(0, 2)) + 1).padStart(2, "0")}-10`, accn: `${y}-${d}` })));
  const answers: [RegExp, unknown][] = [
    [/finance\.yahoo/, chart], [/company_tickers/, { 0: { cik_str: 320193, ticker: "AAPL" } }], [/submissions-001/, page("2023-10-30", "2023-01-30")],
    [/submissions/, { tickers: ["AAPL"], sic: "", sicDescription: "", filings: { recent: page("2026-10-29", "2026-01-29"), files: [
      { name: "CIK0000320193-submissions-001.json", filingTo: "2023-12-31" }, { name: "CIK0000320193-submissions-002.json", filingTo: "2018-12-31" }] } }],
    [/companyfacts/, { facts: { "us-gaap": { EarningsPerShareDiluted: { units: { "USD/shares": eps } } } } }], [/-index\.htm$/, INDEX],
    [/020261029\/release/, release("Nine Months Ended September 30,", 2026, ["3.60", "2.90"])], [/020260129\/release/, release("Year Ended December 31,", 2025, ["4.00", "3.50"])],
    [/020231030\/release/, release("Nine Months Ended September 30,", 2023, ["3.40", "2.80"])], [/020230130\/release/, release("Year Ended December 31,", 2022, ["4.00", "3.60"])],
  ];
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    asked.push(String(url));
    const body = answers.find(([test]) => test.test(String(url)))?.[1];
    return new Response(typeof body === "string" ? body : JSON.stringify(body ?? null), { status: body ? 200 : 404 });
  });
  return asked;
}

test("four releases give both versions on today's shares, also from SEC's older pages, in a table that passes its check", async (t) => {
  const asked = pretend(t), growth = await adjustedGrowth("AAPL", Date.parse("2026-12-22"));
  assert.deepEqual([growth.quarters, growth.year], [{ end: "2026-09-30", now: 4.7, then: 2.3 }, { end: "2025-12-31", now: 4, then: 2 }]);
  assert.equal(growth.filings.length, 4);
  assert.ok(asked.some((u) => u.endsWith("submissions-001.json")) && !asked.some((u) => u.endsWith("submissions-002.json")));
  assert.equal(asked.filter((u) => u.endsWith("release.htm")).length, 4);
  const csv = [GROWTH_COLUMNS.map(([name]) => name).join(","), growthLine("AAPL", growth)].join("\n");
  assert.deepEqual(faults(csv), []);
  assert.equal(summary(csv), "1 companies; both ends of the last four quarters for 1, of the last year for 1.");
  assert.deepEqual(faults(csv.replace("four quarters", "someone@example.com")), ["line 2: how"]);
});

test("months so far without a day are told by the newest fiscal year and the official figure", () => {
  const html = `<table><tr><td></td><td>Q3</td><td>Q3</td><td>YTD</td><td>YTD</td></tr><tr><td></td><td>FY2026</td><td>FY2025</td><td>FY2026</td><td>FY2025</td></tr>
    <tr><td>Diluted EPS</td><td>0.40</td><td>0.30</td><td>1.10</td><td>0.90</td></tr><tr><td>Adjusted diluted EPS</td><td>0.52</td><td>0.41</td><td>1.55</td><td>1.20</td></tr></table>`;
  assert.deepEqual(releaseEps(html, { end: "2026-03-31", months: 9, official: { now: 1.1, before: 0.9 }, number: 3 }).adjusted, { now: 1.55, before: 1.2 });
});

const rowsOf = (...rows: string[]) => `<table>${rows.map((r) => `<tr>${r.split("|").map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;

test("earnings per share in cents are put in dollars", () => {
  const html = rowsOf("Twelve Months Ended June 30, 2023||", "($ million)|Net Income|EPS (Diluted US cents)", "Adjusted Net income and EPS|1,089|73.3")
    .replace("<td>Twelve Months Ended June 30, 2023</td><td></td><td></td>", '<td></td><td colspan="2">Twelve Months Ended June 30, 2023</td>');
  assert.equal(releaseEps(html, { end: "2023-06-30", months: 12, official: { now: null, before: null } }).adjusted.now, 0.733);
});

test("a bare year beside numbered quarters is the whole year, and never a quarter", () => {
  const html = rowsOf("|4Q22|3Q22|4Q21|2022|2021", "Diluted net income per share|0.88|1.17|0.94|4.31|3.36", "Adj. diluted operating income per share|0.90|1.17|0.95|4.34|3.38");
  const read = (months: number, now: number, before: number) => releaseEps(html, { end: "2022-12-31", months, official: { now, before }, number: 4 }).adjusted;
  assert.deepEqual(read(12, 4.31, 3.36), { now: 4.34, before: 3.38 });
  assert.deepEqual(read(3, 0.88, 0.94), { now: 0.9, before: 0.95 });
});

test("releases are looked for as far back as a third quarter needs, until the next one has come", () => {
  // The first quarter of 2022 is needed until 200 days after the third of 2026; the next one's release came at least a week after its end.
  const days = (Date.parse("2026-09-30") - Date.parse("2022-03-31")) / 86_400_000 + 200;
  assert.ok(REACH >= days, `${REACH} < ${days}`);
});
