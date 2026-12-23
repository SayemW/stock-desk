import assert from "node:assert/strict";
import { test } from "node:test";
import { abroad, foundOver, HEAD, linesOf, summary, type Row } from "../scripts/abroad.ts";
import { documents, likely, releasesOf, sixKs } from "../src/server/abroad.ts";
import { fiscalQuarters, quarterAfter } from "../src/shared/fiscal-quarters.ts";

test("quarters end with a month, or after 13 weeks", () => {
  assert.deepEqual([1, 2, 3, 4, -1].map((n) => quarterAfter("2025-11-30", n)), ["2026-02-28", "2026-05-31", "2026-08-31", "2026-11-30", "2025-08-31"]);
  assert.equal(quarterAfter("2025-12-28", 1), "2026-03-29");
  assert.deepEqual(fiscalQuarters("2025-12-31", "2026-12-23", 15, 5), ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31", "2025-09-30"]);
  // The last one ended a few days ago, so that no release can be out.
  assert.equal(fiscalQuarters("2026-03-31", "2026-10-05", 15, 1)[0], "2026-06-30");
});

const page = (rows: [form: string, filed: string, about: string, size: number][]) => ({
  form: rows.map((r) => r[0]), filingDate: rows.map((r) => r[1]), reportDate: rows.map((r) => r[2]), size: rows.map((r) => r[3]), accessionNumber: rows.map((_, i) => `0-26-${i}`),
});

test("of the filings after a quarter's end those of its last day come first, then the larger ones", () => {
  const all = sixKs(page([["6-K", "2026-10-29", "2026-10-29", 900], ["6-K", "2026-10-29", "2026-09-30", 50], ["20-F", "2026-10-29", "2026-09-30", 50], ["6-K", "2026-10-03", "2026-09-30", 50], ["6-K/A", "2026-11-20", "", 1000], ["6-K", "2027-02-20", "2026-12-31", 50]]));
  assert.deepEqual(likely(all, "2026-09-30").map((f) => f.accn), ["0-26-1", "0-26-4", "0-26-0"]);
});

const row = (...cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const index = (...files: [file: string, type: string, size: number][]) => `<table>${files.map(([file, type, size], i) => row(String(i + 1), "x", `<a href="/x/${file}">${file}</a>`, type, String(size))).join("")}</table>`;

test("a filing's documents are its release and the 6-K itself, without covers, pictures and books", () => {
  const list = index(["six.htm", "6-K", 20_000], ["a.htm", "EX-99.1", 90_000], ["cover.htm", "EX-99.2", 5_000], ["deal.htm", "EX-4.1", 200_000], ["p.jpg", "GRAPHIC", 300_000], ["all.htm", "EX-99.3", 9_000_000]);
  assert.deepEqual(documents(list, "https://f"), ["https://f/a.htm", "https://f/six.htm"]);
});

test("the quarters of two years are read from the filings and proven by both years", async () => {
  const SALES: Record<string, number> = { "2024-1": 100, "2024-2": 110, "2024-3": 120, "2024-4": 130, "2025-1": 140, "2025-2": 150, "2025-3": 160, "2025-4": 170, "2026-1": 200, "2026-2": 210, "2026-3": 220 };
  const quarters = Object.keys(SALES).filter((q) => q > "2025").map((q) => q.split("-").map(Number) as [number, number]);
  const ends = ["03-31", "06-30", "09-30", "12-31"], filed = ["-05-05", "-08-05", "-11-05", "-02-05"];
  const filings = sixKs(page(quarters.map(([y, q]) => ["6-K", `${q === 4 ? y + 1 : y}${filed[q - 1]}`, `${y}-${ends[q - 1]}`, 500])));
  const asked: string[] = [], text = async (url: string) => {
    asked.push(url);
    const [y, q] = quarters[Number(/0-?26-?(\d+)/.exec(url)![1])]!;
    if (url.endsWith("-index.htm")) return index(["r.htm", "EX-99.1", 50_000]);
    return `<p>(in thousands)</p><table>${row("", `Q${q} ${y}`, `Q${q} ${y - 1}`)}${row("Revenue", `${SALES[`${y}-${q}`]!},000`, `${SALES[`${y - 1}-${q}`]!},000`)}${row("Net income", "9,000", "8,000")}</table>`;
  };
  const years = [{ end: "2025-12-31", sales: 620e6, profit: null, eps: null }, { end: "2024-12-31", sales: 460e6, profit: null, eps: 1 }];
  const releases = await releasesOf({ cik: 7, years }, filings, text, "2026-12-23"), found = foundOver(releases, years);
  assert.equal(asked.length, 14, "a list and a release for each of the seven");
  const one: Row = { symbol: "ABR", currency: "EUR", found, releases, how: "" }, lines = linesOf(one);
  assert.equal(HEAD.split(",").length, lines[0]!.split(",").length);
  assert.equal(lines[0], "ABR,EUR,2026-09-30,sales,220000000,160000000,year,https://www.sec.gov/Archives/edgar/data/7/0266/0-26-6-index.htm");
  assert.deepEqual(lines.filter((l) => l.includes(",sales,")).map((l) => l.split(",")[2]), ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31", "2025-09-30", "2025-06-30", "2025-03-31"]);
  assert.equal(lines.at(-1), "ABR,EUR,,eps,,,a quarter is missing for 2024-12-31,");
  assert.match(summary([one, { ...one, found: [], how: "failed" }]), /^sales: failed 1, proven by the year 1; quarters 7, companies with six or more 1\nprofit: failed 1, no total 1; quarters 0/);
});

test("asked for are companies with a recent year and no quarters", () => {
  const data = (quarters: object[], end: string, more = {}) => JSON.stringify({ quarters, years: [{ end: "2023-12-31", sales: 4, eps: 1 }, { end, sales: 200, margin: 10, eps: 2 }, { end: "2026-12-31", sales: null, eps: null }], ...more });
  const all = abroad([{ symbol: "A", data: data([{}], "2025-12-31") }, { symbol: "OLD", data: data([], "2024-12-31") }, { symbol: "TSM", data: data([], "2025-12-31", { currency: "TWD" }) }], "2026-12-23");
  assert.deepEqual([...all], [["TSM", { currency: "TWD", years: [{ end: "2025-12-31", sales: 200, profit: 20, eps: 2 }, { end: "2023-12-31", sales: 4, profit: null, eps: 1 }] }]]);
});
