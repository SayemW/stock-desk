// Reading the figures out of a report's own file.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_QUARTERS, factsIn, filesOf, ownFile } from "../src/server/filing-facts.ts";

const REPORT = { accn: "0-26-5", form: "10-Q", filed: "2026-12-07" };
const context = (id: string, dates: string, { cik = "0000000007", segment = "" } = {}) => `<context id="${id}">
  <entity><identifier scheme="http://www.sec.gov/CIK">${cik}</identifier>${segment && `<segment><xbrldi:explicitMember dimension="us-gaap:StatementClassOfStockAxis">${segment}</xbrldi:explicitMember></segment>`}</entity>
  <period>${dates}</period></context>`;
const QUARTER = "<startDate>2026-08-02</startDate><endDate>2026-10-31</endDate>";
const FILE = `<?xml version="1.0"?><xbrl xmlns:us-gaap="http://fasb.org/us-gaap/2026">
  ${context("c-1", QUARTER)}${context("c-2", "<instant>2026-10-31</instant>")}
  ${context("c-3", QUARTER, { segment: "us-gaap:CommonClassBMember" })}${context("c-4", QUARTER, { cik: "0000000008" })}
  <unit id="usd"><measure>iso4217:USD</measure></unit><unit id="shares"><measure>shares</measure></unit>
  <unit id="each"><divide><unitNumerator><measure>iso4217:USD</measure></unitNumerator><unitDenominator><measure>shares</measure></unitDenominator></divide></unit>
  <us-gaap:Revenues contextRef="c-1" decimals="-3" id="f-1" unitRef="usd">6256000000</us-gaap:Revenues>
  <us-gaap:EarningsPerShareDiluted
    contextRef="c-1"
    decimals="2"
    unitRef="each">-1.91</us-gaap:EarningsPerShareDiluted>
  <us-gaap:EarningsPerShareDiluted contextRef="c-3" unitRef="each">2.5</us-gaap:EarningsPerShareDiluted>
  <us-gaap:Revenues contextRef="c-4" unitRef="usd">5</us-gaap:Revenues>
  <us-gaap:NetIncomeLoss contextRef="c-1" unitRef="usd" xsi:nil="true"/>
  <us-gaap:RevenueRecognitionPolicy contextRef="c-1">&lt;p&gt;2026 in words&lt;/p&gt;</us-gaap:RevenueRecognitionPolicy>
  <dei:EntityCommonStockSharesOutstanding contextRef="c-2" unitRef="shares">318041833</dei:EntityCommonStockSharesOutstanding>
  <own:Revenues contextRef="c-1" unitRef="usd">7</own:Revenues>
</xbrl>`;

test("a report's own file gives what the collected data would: of the company as a whole, and by its usual names", () => {
  const quarter = { start: "2026-08-02", end: "2026-10-31", ...REPORT };
  assert.deepEqual(factsIn(FILE, 7, REPORT), { facts: {
    "us-gaap": { Revenues: { units: { USD: [{ ...quarter, val: 6256000000 }] } }, EarningsPerShareDiluted: { units: { "USD/shares": [{ ...quarter, val: -1.91 }] } } },
    dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-10-31", val: 318041833, ...REPORT }] } } },
  } });
  assert.deepEqual(factsIn("<html>Not found</html>", 7, REPORT), { facts: {} });
});

test("names can stand with their prefix, as some programs write them", () => {
  const other = FILE.replace(/<(\/?)(xbrl|context|entity|identifier|period|startDate|endDate|instant|unit|divide|unitNumerator|unitDenominator|measure)(?=[ >])/g, "<$1xbrli:$2").replaceAll(">shares<", ">xbrli:shares<");
  assert.deepEqual(factsIn(other, 7, REPORT), factsIn(FILE, 7, REPORT));
});

test("only recent reports are asked for, the newest first and four at most", async () => {
  const asked: string[] = [], report = (end: string) => ({ ...REPORT, end, file: ownFile(7, `0-26-${end.slice(2, 4)}${end.slice(5, 7)}`, "our.htm") });
  const ends = ["2020-12-31", "2026-03-31", "2026-06-30", "2025-12-31", "2026-09-30", "2026-10-31"];
  const { file, ...without } = report("2026-11-30");
  assert.ok(file);
  const found = await filesOf([without, ...ends.map(report)], async (_, { url }) => (asked.push(url), {}), Date.parse("2026-12-23"));
  assert.deepEqual(asked.map((url) => url.split("/").at(-2)), ["0262610", "0262609", "0262606"]);
  assert.equal(found.length, 3);
  // The newest of a company abroad may be of more than a year ago.
  assert.equal((await filesOf([{ ...report("2025-09-30"), form: "20-F" }, report("2025-09-30")], async () => ({}), Date.parse("2026-12-23"))).length, 1);
  const abroad = ["2026-11-30", "2026-10-31", "2026-09-30", "2026-08-31", "2026-07-31", "2026-06-30"].map((end) => ({ ...report(end), form: "6-K" }));
  asked.length = 0;
  await filesOf([...abroad, { ...report("2025-12-31"), form: "20-F" }], async (_, { url }) => (asked.push(url), {}), Date.parse("2026-12-23"));
  assert.deepEqual(asked.map((url) => url.split("/").at(-2)), ["0262512", "0262611", "0262610", "0262609", "0262608", "0262607"], "many quarters don't push the year out");
  // Johnson Outdoors, whose year ends in autumn: its quarter to September 2024 is that year less the nine months in the report of June 2025.
  const autumn = ["2026-10-02", "2026-07-03", "2026-04-03", "2026-01-02", "2025-10-03", "2025-06-27", "2025-03-28"].map(report);
  asked.length = 0;
  await filesOf(autumn, async (_, { url }) => (asked.push(url), {}), Date.parse("2027-02-01"), ALL_QUARTERS);
  assert.deepEqual([asked.length, asked.at(-1)!.split("/").at(-2)], [6, "0262506"], "all that nine quarters need");
});
