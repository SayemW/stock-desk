import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-"));
const { companyFinancials, companyRecord } = await import("../src/server/sec.ts");
const { allCompanies, downloadCompanies } = await import("../src/server/companies.ts");
const { db } = await import("../src/server/db.ts");

const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const [q1, q2] = [day(140), day(49)];
const sales = (accn: string, end: string, val: number) =>
  ({ accn, start: new Date(Date.parse(end) - 90 * 86_400_000).toISOString().slice(0, 10), end, val, filed: end, form: "10-Q" });
const facts = (...list: object[]) => ({ facts: { "us-gaap": { Revenues: { units: { USD: list } } } } });

test("a report that SEC's data keeps under a subsidiary's number is found by its own", async (t) => {
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    asked.push(url);
    const answer = (body: object) => new Response(JSON.stringify(body));
    if (url.includes("/submissions/")) {
      return answer({ tickers: ["PAR"], sic: "4911", sicDescription: "Electric Services", filings: { recent: {
        form: ["10-Q", "10-Q"], filingDate: [day(20), day(110)], reportDate: [q2, q1], accessionNumber: ["b", "a"], items: ["", ""], primaryDocument: ["b.htm", "a.htm"], isInlineXBRL: [1, 1],
      } } });
    }
    if (url.endsWith("/CIK0000000001.json")) return answer(facts(sales("a", q1, 10)));
    // The subsidiary's own report of the quarter before isn't the parent's.
    if (url.endsWith("/CIK0000000002.json")) return answer(facts(sales("own", q1, 3), sales("b", q2, 12)));
    if (url.includes("/frames/us-gaap/Assets/")) return answer({ data: [{ cik: 2, entityName: "Parent", accn: "b" }, { cik: 3, entityName: "Other", accn: "z" }] });
    return new Response("", { status: 404 });
  });
  const { quarters } = await companyRecord("PAR", 1, []);
  assert.deepEqual(quarters.map((q) => [q.end, q.sales]), [[q1, 10], [q2, 12]]);
  assert.equal(asked.some((url) => url.includes("CIK0000000003")), false);
});

test("a report that SEC's data has under no number is read from its own file", async (t) => {
  const asked: string[] = [], report = `<xbrl><context id="c-1"><entity><identifier scheme="http://www.sec.gov/CIK">0000000007</identifier></entity>
    <period><startDate>${day(139)}</startDate><endDate>${q2}</endDate></period></context><unit id="usd"><measure>iso4217:USD</measure></unit>
    <us-gaap:Revenues contextRef="c-1" unitRef="usd">12</us-gaap:Revenues></xbrl>`;
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const answer = (body: object) => new Response(JSON.stringify(body));
    if (url.includes("/submissions/")) {
      return answer({ tickers: ["OUR"], sic: "", sicDescription: "", filings: { recent: {
        form: ["10-Q", "10-Q"], filingDate: [day(20), day(110)], reportDate: [q2, q1], accessionNumber: ["0-26-2", "0-26-1"], items: ["", ""], primaryDocument: ["our-2.htm", "our-1.htm"], isInlineXBRL: [1, 1],
      } } });
    }
    if (url.endsWith("/CIK0000000007.json")) return answer({ facts: { "us-gaap": { ...facts(sales("0-26-1", q1, 10)).facts["us-gaap"], EarningsPerShareDiluted: { units: { "USD/shares": [sales("0-26-1", q1, 1)] } } } } });
    if (url.includes("/Archives/")) return asked.push(url), new Response(report, { status });
    return new Response("", { status: 404 });
  });
  const read = async () => (await companyRecord("OUR", 7, [])).quarters.map((q) => q.sales);
  assert.deepEqual(await read(), [10, 12]);
  assert.deepEqual(asked, ["https://www.sec.gov/Archives/edgar/data/7/0262/our-2_htm.xml"], "only the one that's missing");
  assert.deepEqual([await read(), asked.length], [[10, 12], 1], "once is enough");
  const forget = () => db.exec("DELETE FROM cache WHERE key LIKE 'report:%'");
  status = 404;
  forget();
  assert.deepEqual(await read(), [10, null], "without the file the gap shows, as before");
  status = 403;
  await assert.rejects(read(), /403/, "a refusal is one, and all wait");
});

test("a company with a report missing is fetched again, one without isn't", async () => {
  let records = 0;
  const period = (sales: number | null) => ({ start: "", end: q2, eps: null, sales, epsChange: null, salesChange: null, epsDerived: false, salesDerived: false, announced: null });
  const none = { eps: null, sales: null };
  const source = {
    oldSplits: async () => [],
    state: async () => ({ cik: 1, sic: "", industry: "", latest: "b" }),
    record: async () => (records++, { quarters: [period(records > 1 ? 12 : null)], years: [], annual: {} as never, shares: 1, trailing: none, trailing5: none, annuals: [], counts: [] }),
  };
  for (let look = 0; look < 3; look++) {
    db.prepare("UPDATE companies SET checked_at = 0").run();
    await downloadCompanies(["PAR"], { source, each: 0 });
  }
  assert.equal(records, 2);
  assert.equal([...allCompanies(["PAR"])][0]!.quarters[0]!.sales, 12);
});

test("the panel shows a company's own figures when SEC's lists fail, and the stored record waits for them", async (t) => {
  const put = db.prepare("INSERT INTO cache (key, value, fetched_at) VALUES (?, ?, ?)");
  put.run("cik:2:OWN", "5", Date.now());
  put.run("submissions:8:5", JSON.stringify({ name: "Own", tickers: ["OWN"], sic: "", industry: "", announcements: [], interims: [], older: [], succeeded: null, ceased: null,
    reports: [{ form: "10-Q", accn: "b", end: day(400), filed: day(360) }, { form: "10-Q", accn: "a", end: q1, filed: day(110) }] }), Date.now());
  put.run("facts:5", JSON.stringify(facts(sales("a", q1, 10))), Date.now());
  t.mock.method(globalThis, "fetch", async (url: string) =>
    (url.includes("/companyfacts/") ? new Response(JSON.stringify(facts(sales("a", q1, 10)))) : new Response("", { status: 500 })));
  assert.deepEqual((await companyFinancials("OWN", [])).quarters.map((q) => q.sales), [10]);
  await assert.rejects(companyRecord("OWN", 5, []), /500/);
});

test("of a yearly report from abroad SEC's data may have the shares alone, and the rest comes from its own file", async (t) => {
  const [last, before] = [day(300), day(665)], year = (end: string, val: number) => ({ accn: "y1", start: day(665 + 364), end, val, filed: day(560), form: "20-F" });
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    asked.push(url);
    if (url.includes("/submissions/")) {
      return new Response(JSON.stringify({ tickers: ["TAI"], sic: "3674", sicDescription: "Semiconductors", filings: { recent: {
        form: ["6-K", "20-F", "20-F"], filingDate: [day(20), day(190), day(560)], reportDate: [day(50), last, before], accessionNumber: ["k", "y2", "y1"], items: ["", "", ""], primaryDocument: ["k.htm", "y2.htm", "y1.htm"], isInlineXBRL: [0, 1, 1],
      } } }));
    }
    if (url.endsWith("/CIK0000000009.json")) {
      return new Response(JSON.stringify({ facts: { "ifrs-full": { Revenue: { units: { TWD: [year(before, 2894)] } } }, dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ accn: "y2", end: last, val: 25, filed: day(190), form: "20-F" }] } } }, srt: { StockRepurchased: { units: { shares: [{ accn: "y2", end: last, val: 3, filed: day(190), form: "20-F" }] } } } } }));
    }
    // As in a 40-F, whose figures are in an attachment.
    if (url.endsWith("/y2/index.json")) return new Response(JSON.stringify({ directory: { item: [{ name: "y2.htm" }, { name: "accounts_htm.xml" }] } }));
    if (url.endsWith("/y2/accounts_htm.xml")) {
      return new Response(`<xbrl><context id="c"><entity><identifier scheme="x">0000000009</identifier></entity><period><startDate>${day(664)}</startDate><endDate>${last}</endDate></period></context>
        <unit id="t"><measure>iso4217:TWD</measure></unit><ifrs-full:Revenue contextRef="c" unitRef="t">3809</ifrs-full:Revenue></xbrl>`);
    }
    return new Response("", { status: 404 });
  });
  const { years, quarters, missing, currency } = await companyRecord("TAI", 9, []).then((r) => ({ ...r, missing: r.older.missing }));
  assert.deepEqual([years.map((y) => [y.end, y.sales]), quarters, missing, currency], [[[before, 2894], [last, 3809]], [], [], "TWD"]);
  assert.equal(asked.some((url) => url.includes("/frames/")), false, "no other company has it");
  assert.deepEqual(asked.filter((url) => url.includes("/y2/")).map((url) => url.split("/").at(-1)), ["y2_htm.xml", "index.json", "accounts_htm.xml"]);
});

test("earnings per share that a report gives by class alone come from its own file, for the class that trades", async (t) => {
  const asked: string[] = [], context = (id: string, member: string) => `<context id="${id}"><entity><identifier scheme="x">0000000008</identifier><segment><xbrldi:explicitMember dimension="us-gaap:StatementClassOfStockAxis">us-gaap:CommonClass${member}Member</xbrldi:explicitMember></segment></entity><period><startDate>${day(139)}</startDate><endDate>${q2}</endDate></period></context>`;
  const eps = (id: string, value: number) => `<us-gaap:EarningsPerShareDiluted contextRef="${id}" unitRef="e">${value}</us-gaap:EarningsPerShareDiluted>`;
  const title = (id: string, letter: string) => `<dei:Security12bTitle contextRef="${id}">Class ${letter} Common Stock</dei:Security12bTitle><dei:TradingSymbol contextRef="${id}">TWO-${letter}</dei:TradingSymbol>`;
  const report = `<xbrl>${context("a", "A")}${context("b", "B")}<unit id="e"><divide><unitNumerator><measure>iso4217:USD</measure></unitNumerator><unitDenominator><measure>shares</measure></unitDenominator></divide></unit>${title("a", "A")}${title("b", "B")}${eps("a", 3)}${eps("b", 4.5)}</xbrl>`;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("/submissions/")) return new Response(JSON.stringify({ tickers: ["TWO-A", "TWO-B"], sic: "", sicDescription: "", filings: { recent: { form: ["10-Q"], filingDate: [day(20)], reportDate: [q2], accessionNumber: ["0-26-8"], items: [""], primaryDocument: ["two.htm"], isInlineXBRL: [1] } } }));
    if (url.endsWith("/CIK0000000008.json")) return new Response(JSON.stringify(facts(sales("0-26-8", q2, 100))));
    if (url.includes("/Archives/")) return asked.push(url), new Response(report);
    return new Response("", { status: 404 });
  });
  const read = async (symbol: string) => (await companyRecord(symbol, 8, [])).quarters.map((q) => [q.sales, q.eps]);
  assert.deepEqual([await read("TWO.A"), await read("TWO.B"), asked.length], [[[100, 3]], [[100, 4.5]], 1], "one file for both");
});
