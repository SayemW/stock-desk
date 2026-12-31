// Which splits of a receipt were splits of the company's shares: its own reports tell.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { financials } from "../src/server/financials.ts";
import { ofReceipt } from "../src/server/receipt-splits.ts";
import type { Split } from "../src/shared/types.ts";

const { downloadCompanies, olderFigures, storedCompany } = await import("../src/server/companies.ts");
const { cached } = await import("../src/server/db.ts");
const { companyRecord } = await import("../src/server/sec.ts");

const year = (y: number, val: number, filed: string, more = {}) => ({ start: `${y}-01-01`, end: `${y}-12-31`, val, filed, form: "20-F", ...more });
const read = (...list: ReturnType<typeof year>[]): CompanyFacts => ({ facts: { "us-gaap": { EarningsPerShareDiluted: { units: { "USD/shares": list } } } } });
/** Each year's earnings, with the split that nothing is known of. */
const shown = (data: CompanyFacts, splits: Split[]) => {
  const on = ofReceipt(data, splits);
  return financials(on.facts, on.splits).years.map((y) => [y.eps, y.epsChange && Math.round(y.epsChange), y.beforeSplit ?? ""]);
};
const split = { date: "2024-10-04", ratio: 1 / 6 };

test("a receipt that stands for more shares changes nothing in the earnings of one share", () => {
  const same = read(year(2022, 8.45, "2023-05-01"), year(2022, 8.45, "2024-05-01"), year(2023, 6.73, "2024-05-01"), year(2023, 6.73, "2025-05-01"), year(2024, 3.64, "2025-05-01"));
  assert.deepEqual(shown(same, [split]), [[8.45, null, ""], [6.73, -20, ""], [3.64, -46, ""]]);
});

test("a split that the company put its earlier earnings right for was one of the shares too", () => {
  const data = read(year(2022, 700, "2023-06-20"), year(2023, 810, "2024-06-20"), year(2023, 162, "2025-06-20"), year(2024, 157.14, "2025-06-20"));
  assert.deepEqual(shown(data, [{ date: "2024-10-09", ratio: 5 }]), [[140, null, ""], [162, 16, ""], [157.14, -3, ""]]);
});

test("until a report after the split has a year again, the earnings stay as filed and say so, and aren't compared with later ones", () => {
  const before = [year(2022, 5, "2023-05-01"), year(2023, 6, "2024-05-01")], day = "2024-10-04";
  assert.deepEqual(shown(read(...before), [split]), [[5, null, day], [6, 20, day]]);
  assert.deepEqual(shown(read(...before, year(2024, 9, "2025-05-01")), [split]), [[5, null, day], [6, 20, day], [9, null, ""]]);
  assert.deepEqual(shown(read(...before, year(2023, 6, "2025-05-01"), year(2024, 9, "2025-05-01")), [split]), [[5, null, ""], [6, 20, ""], [9, 50, ""]], "one year again tells of all before");
});

test("a report from shortly before the split can have it in already: then the split counts from that report on, also once a later one repeats it", () => {
  const five = { date: "2026-05-07", ratio: 5 }, old = [year(2022, 4.57, "2025-04-25"), year(2023, 5.16, "2025-04-25"), year(2024, 14.02, "2025-04-25")];
  const now = [year(2023, 1.03, "2026-04-29"), year(2024, 2.8, "2026-04-29"), year(2025, 2.47, "2026-04-29")], next = [year(2024, 2.8, "2027-04-29"), year(2025, 2.47, "2027-04-29"), year(2026, 3, "2027-04-29")];
  const right = [[0.914, null, ""], [1.03, 13, ""], [2.8, 172, ""], [2.47, -12, ""]];
  assert.deepEqual(shown(read(...old, ...now), [five]), right);
  assert.deepEqual(shown(read(...old, ...now, ...now), [five]), right, "a report's own file often names a figure twice");
  assert.deepEqual(shown(read(...old, ...now, ...next), [five]), [...right, [3, 21, ""]]);
});

test("a report from shortly before the split that doesn't have it tells nothing", () => {
  const data = read(year(2023, 6, "2024-05-01"), year(2023, 6, "2025-05-01"), year(2024, 9, "2025-05-01")), day = "2025-08-01";
  assert.deepEqual(shown(data, [{ date: day, ratio: 1 / 10 }]), [[6, null, day], [9, 50, day]]);
});

test("a company that files its earnings from continuing operations only tells by those", () => {
  const list = [year(2023, 245.65, "2024-06-25"), year(2023, 245.65, "2025-06-25"), year(2024, 298.05, "2025-06-25")];
  const data = { facts: { "us-gaap": { IncomeLossFromContinuingOperationsPerDilutedShare: { units: { "USD/shares": list } } } } };
  assert.deepEqual(shown(data, [{ date: "2025-02-28", ratio: 5 }]), [[245.65, null, ""], [298.05, 21, ""]]);
});

test("of two splits between two reports each is told by itself", () => {
  const splits = [split, { date: "2025-01-10", ratio: 1 / 30 }], data = (again: number) => read(year(2022, 1, "2023-05-01"), year(2023, 2, "2024-05-01"), year(2023, again, "2025-05-01"));
  assert.deepEqual([2, 12, 60, 360].map((again) => ofReceipt(data(again), splits).splits.length), [0, 1, 1, 2]);
  assert.deepEqual(shown(data(60), splits)[0], [30, null, ""]);
});

test("what was filed per receipt goes with the receipt, and tells nothing of the shares", () => {
  const each = { perReceipt: true }, data = read(year(2022, 5, "2023-05-01"), year(2023, 6, "2024-05-01", each), year(2024, 40, "2025-05-01", each));
  assert.deepEqual(shown(data, [split]), [[5, null, "2024-10-04"], [36, null, ""], [40, 11, ""]]);
  assert.deepEqual([ofReceipt(data, [split]).isPerShare, ofReceipt(read(year(2022, 5, "2023-05-01")), []).isPerShare], [undefined, true]);
});

test("earnings per share that are worked out from the profit and the average number of shares have the mark too", () => {
  const years = [2023, 2024, 2025], each = (val: (i: number) => number) => years.map((y, i) => year(y, val(i), `${y + 1}-05-01`));
  const data = { facts: { "us-gaap": { NetIncomeLoss: { units: { USD: each((i) => (i + 1) * 1e6) } }, WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: each(() => 1e6) } } } } };
  assert.deepEqual(shown(data, [{ date: "2025-08-01", ratio: 1 / 10 }]), [[1, null, "2025-08-01"], [2, 100, "2025-08-01"], [3, null, ""]]);
  const on = ofReceipt(data, [{ date: "2025-08-01", ratio: 1 / 10 }]);
  assert.deepEqual(financials(on.facts, on.splits).years.map((y) => y.epsWorkedOut), [true, true, true]);
});

test("a quarter isn't worked out from a year and nine months on other shares", () => {
  const nine = { start: "2024-01-01", end: "2024-09-30", val: 6, filed: "2024-10-01", form: "6-K" }, data = read(nine as ReturnType<typeof year>, year(2024, 9, "2025-05-01"));
  const on = ofReceipt(data, [split]);
  assert.deepEqual(financials(on.facts, on.splits).quarters.map((q) => q.eps), []);
  assert.deepEqual(financials(data, []).quarters.map((q) => q.eps), [3]);
});

test("only a receipt's splits are looked at so, and a new one leaves its stored earnings alone", async (t) => {
  const years = Array.from({ length: 8 }, (_, i) => year(2018 + i, 1 + i, `${2019 + i}-05-01`)), facts = read(...years, year(2024, 7, "2026-05-01"));
  await cached("symbols:3", 3_600_000, async () => [{ symbol: "RCPT", name: "Receipt", exchange: "NASDAQ", receipt: true }, { symbol: "SHR", name: "Share", exchange: "NASDAQ" }]);
  t.mock.method(globalThis, "fetch", async (url: string) => (String(url).includes("companyfacts") ? new Response(JSON.stringify(facts))
    : String(url).includes("submissions") ? new Response(JSON.stringify({ tickers: ["RCPT", "SHR"], sic: "7372", filings: { recent: { form: [], filingDate: [], reportDate: [], accessionNumber: [], items: [], primaryDocument: [], isInlineXBRL: [] }, files: [] } })) : new Response("", { status: 404 })));
  const old = { date: "2025-10-04", ratio: 1 / 2 }, eps = async (symbol: string) => (await companyRecord(symbol, 78, [old])).years.map((y) => y.eps);
  assert.deepEqual([(await eps("RCPT")).at(-3), (await eps("SHR")).at(-3)], [6, 12]);
  const state = async () => ({ cik: 78, sic: "7372", industry: "", latest: "a 2026-05-01" });
  await downloadCompanies(["RCPT", "SHR"], { source: { state, record: companyRecord, oldSplits: async () => [] }, each: 0 });
  const today = new Date().toISOString().slice(0, 10), now = [{ date: today, ratio: 1 / 10 }], of = (symbol: string) => [storedCompany(symbol, undefined, now)!.years.at(-1)!.eps, olderFigures(symbol, now)!.years.eps[0]];
  assert.deepEqual([of("RCPT"), of("SHR")], [[8, 1], [80, 10]]);
});
