// Which splits of a receipt were splits of the company's shares: its own reports tell.
import assert from "node:assert/strict";
import { test } from "node:test";
import { financials } from "../src/server/financials.ts";
import { ofShares } from "../src/server/receipt-splits.ts";

const { cached } = await import("../src/server/db.ts");
const { companyRecord } = await import("../src/server/sec.ts");

const year = (y: number, val: number, filed: string) => ({ start: `${y}-01-01`, end: `${y}-12-31`, val, filed, form: "20-F" });
const read = (...list: ReturnType<typeof year>[]) => ({ facts: { "us-gaap": { EarningsPerShareDiluted: { units: { "USD/shares": list } } } } });
const split = { date: "2024-10-04", ratio: 1 / 6 };

test("a receipt that stands for more shares changes nothing in the earnings of one share", () => {
  const same = read(year(2022, 8.45, "2023-05-01"), year(2022, 8.45, "2024-05-01"), year(2023, 6.73, "2024-05-01"), year(2023, 6.73, "2025-05-01"), year(2024, 3.64, "2025-05-01"));
  assert.deepEqual(ofShares(same, [split]), []);
  assert.deepEqual(financials(same, ofShares(same, [split])).years.map((y) => y.eps), [8.45, 6.73, 3.64]);
});

test("a split that the company put its earlier earnings right for was one of the shares too", () => {
  const five = { date: "2024-10-09", ratio: 5 }, data = read(year(2022, 700, "2023-06-20"), year(2023, 810, "2024-06-20"), year(2023, 161.97, "2025-06-20"), year(2024, 157.14, "2025-06-20"));
  assert.deepEqual(ofShares(data, [five]), [five]);
  assert.deepEqual(financials(data, ofShares(data, [five])).years.map((y) => y.eps), [140, 161.97, 157.14]);
});

test("until a report after the split has a year again, the earnings stay as filed", () => {
  assert.deepEqual(ofShares(read(year(2023, 6.73, "2024-05-01")), [split]), []);
  assert.deepEqual(ofShares(read(year(2023, 6.73, "2024-05-01"), year(2023, 40.4, "2025-05-01")), [split, { date: "2025-01-10", ratio: 1 / 3 }]), [], "two splits between them: neither is told");
});

test("only a receipt's splits are looked at so", async (t) => {
  const facts = read(year(2024, 8.45, "2025-05-01"), year(2024, 8.45, "2026-05-01"), year(2025, 6.73, "2026-05-01")), later = { date: "2026-10-04", ratio: 1 / 6 };
  await cached("symbols:3", 3_600_000, async () => [{ symbol: "RCPT", name: "Receipt", exchange: "NASDAQ", receipt: true }, { symbol: "SHR", name: "Share", exchange: "NASDAQ" }]);
  t.mock.method(globalThis, "fetch", async (url: string) => (String(url).includes("companyfacts") ? new Response(JSON.stringify(facts))
    : String(url).includes("submissions") ? new Response(JSON.stringify({ tickers: ["RCPT", "SHR"], sic: "7372", filings: { recent: { form: [], filingDate: [], reportDate: [], accessionNumber: [], items: [], primaryDocument: [], isInlineXBRL: [] }, files: [] } })) : new Response("", { status: 404 })));
  const shown = async (symbol: string) => (await companyRecord(symbol, 78, [later])).years.map((y) => y.eps);
  assert.deepEqual([await shown("RCPT"), await shown("SHR")], [[8.45, 6.73], [50.7, 40.38]]);
});
