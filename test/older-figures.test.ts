import assert from "node:assert/strict";
import { test } from "node:test";
import { downloadCompanies, olderFigures, storedCompany } from "../src/server/companies.ts";
import { db } from "../src/server/db.ts";
import { companyFinancials, companyRecord } from "../src/server/sec.ts";
import { allFigures } from "../src/shared/older-figures.ts";
import { signed } from "../src/web/format.ts";
import type { Period } from "../src/shared/types.ts";

const day = (time: number) => new Date(time).toISOString().slice(0, 10);
/** Quarters of a made-up company from 2012 on, with its reports; that of one quarter is missing from SEC's data. */
const ENDS = Array.from({ length: 58 }, (_, i) => day(Date.UTC(2012, 3 * i + 3, 0)));
const MISSING = 20;
const accn = (i: number) => `q${i}`, filed = (i: number) => day(Date.parse(ENDS[i]!) + 35 * 86_400_000);
const facts = (unit: string, value: (i: number) => number) => ({ units: { [unit]: ENDS.flatMap((end, i) =>
  (i === MISSING ? [] : [{ start: day(Date.UTC(2012, 3 * i, 1)), end, val: value(i), filed: filed(i), form: "10-Q", accn: accn(i) }])) } });
const latestFirst = ENDS.map((_, i) => i).reverse();
const ANSWERS: Record<string, object> = {
  "/submissions/CIK": { tickers: ["OLD"], sic: "3571", sicDescription: "Computers", filings: { recent: {
    form: latestFirst.map(() => "10-Q"), filingDate: latestFirst.map(filed), reportDate: latestFirst.map((i) => ENDS[i]), accessionNumber: latestFirst.map(accn), items: latestFirst.map(() => ""), primaryDocument: latestFirst.map(() => "a.htm"), isInlineXBRL: latestFirst.map(() => 0),
  } } },
  "/companyfacts/": { facts: { "us-gaap": {
    EarningsPerShareDiluted: facts("USD/shares", (i) => Math.round(100 * (1 + i * 0.037 - (i % 7) * 0.31)) / 100),
    Revenues: facts("USD", (i) => 1_234_567_000 + i * 98_765_000), NetIncomeLoss: facts("USD", (i) => 123_456_000 + i * 7_654_321),
  } } },
};

test("all quarters and years of a company come back as the page of the stock has them from SEC", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const found = Object.entries(ANSWERS).find(([part]) => String(url).includes(part));
    return found ? new Response(JSON.stringify(found[1])) : new Response("", { status: 404 });
  });
  db.prepare("INSERT INTO cache (key, value, fetched_at) VALUES ('cik:2:OLD', '7', ?)").run(Date.now());
  const live = await companyFinancials("OLD", []);
  await downloadCompanies(["OLD"], { source: { oldSplits: async () => [], state: async () => ({ cik: 7, sic: "", industry: "", latest: "a" }), record: companyRecord }, each: 0 });
  const stored = storedCompany("OLD")!, all = allFigures(stored, olderFigures("OLD"));
  const rounded = (p: Period) => ({ ...p, epsChange: signed(p.epsChange), salesChange: signed(p.salesChange), margin: p.margin?.toFixed(1) });
  assert.deepEqual([live.quarters.length, stored.quarters.length, live.missing!.length, "older" in stored], [58, 9, 1, false]);
  assert.deepEqual({ ...all, quarters: all.quarters.map(rounded), years: all.years.map(rounded) }, { ...live, quarters: live.quarters.map(rounded), years: live.years.map(rounded) });
});

test("a company that can't be reached keeps its older figures", async () => {
  const before = olderFigures("OLD");
  await downloadCompanies(["OLD"], { source: { oldSplits: async () => [], state: async () => { throw new Error("offline"); }, record: companyRecord }, each: 0, since: Date.now() + 1000 });
  assert.notEqual(before, null);
  assert.deepEqual(olderFigures("OLD"), before);
});
