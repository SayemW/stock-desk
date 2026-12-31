// The count of shares by the covers of reports: what is taken from a report's own file, and from which report.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ceasedShell, newestReport, newestReports, sharesIn } from "../scripts/covers-count.ts";

const context = (id: string, member = "", cik = 7) => `<context id="${id}"><entity><identifier scheme="http://www.sec.gov/CIK">000000000${cik}</identifier>${member && `<segment><xbrldi:explicitMember dimension="us-gaap:StatementClassOfStockAxis">us-gaap:${member}</xbrldi:explicitMember></segment>`}</entity><period><instant>2026-10-30</instant></period></context>`;

test("the shares on the cover are read by class, and not another company's", () => {
  const cover = (where: string, value: number) => `<dei:EntityCommonStockSharesOutstanding contextRef="${where}" decimals="INF" unitRef="shares">${value}</dei:EntityCommonStockSharesOutstanding>`;
  const xml = `<xbrl>${context("a", "CommonClassAMember")}${context("b", "CommonClassBMember")}${context("whole")}${context("other", "", 8)}${cover("a", 100)}${cover("b", 20)}${cover("whole", 120)}${cover("other", 5)}<dei:EntityRegistrantName contextRef="whole">Ours</dei:EntityRegistrantName></xbrl>`;
  assert.deepEqual(sharesIn(xml, 7).map(({ of, end, value }) => [of.join(), end, value]), [
    ["us-gaap:StatementClassOfStockAxis=us-gaap:CommonClassAMember", "2026-10-30", "100"], ["us-gaap:StatementClassOfStockAxis=us-gaap:CommonClassBMember", "2026-10-30", "20"], ["", "2026-10-30", "120"],
  ]);
});

test("it's the newest report of a quarter or a year, of a changed year too, and no amendment", () => {
  assert.equal(newestReport({ form: ["8-K", "10-K/A", "10-QT", "10-K"], isInlineXBRL: [1, 1, 1, 1] }), 2);
  assert.equal(newestReport({ form: ["10-Q", "10-K"], isInlineXBRL: [0, 1] }), 1);
  assert.equal(newestReport({ form: ["20-F"], isInlineXBRL: [1] }), -1);
});

test("of the newest so many reports each is one of a quarter or a year with a file of its own", () => {
  const list = { form: ["10-Q", "8-K", "10-Q/A", "10-Q", "10-K", "10-Q"], isInlineXBRL: [1, 1, 1, 0, 1, 1] };
  assert.deepEqual([newestReports(list, 2), newestReports(list, 8), newestReports({ form: ["20-F"], isInlineXBRL: [1] }, 8)], [[0, 4], [0, 4, 5], []]);
});

test("a company says by item 5.06 of its newest such notice that it's no longer a shell", () => {
  const list = { form: ["8-K/A", "8-K", "8-K12B", "10-Q", "8-K"], items: ["5.06,9.01", "2.02,9.01", "2.01,5.06,9.01", "", "5.06"], filingDate: ["2026-12-20", "2026-12-11", "2026-12-09", "2026-11-16", "2019-03-01"] };
  assert.equal(ceasedShell(list), "2026-12-09");
  assert.equal(ceasedShell({ form: ["8-K"], items: ["5.02,5.07"], filingDate: ["2026-12-20"] }), null);
});
