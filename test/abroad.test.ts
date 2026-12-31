import assert from "node:assert/strict";
import { test } from "node:test";
import { abroad, foundOver, HEAD, linesOf, summary, type Row } from "../scripts/abroad.ts";
import { documents, foundIn, isByHalves, likely, readRelease, releasesOf, sixKs } from "../src/server/abroad.ts";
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
  assert.deepEqual(documents(list, "https://f"), [{ url: "https://f/a.htm", size: 90_000 }, { url: "https://f/six.htm", size: 20_000 }]);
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

test("a release is found behind larger filings that only have pictures", async () => {
  const notices = Array.from({ length: 6 }, (_, i): [string, string, string, number] => ["6-K", `2026-10-1${i}`, "", 7e6 + i]), asked: string[] = [];
  const text = async (url: string) => {
    asked.push(url);
    if (url.endsWith("0-26-6-index.htm")) return index(["r.htm", "EX-99.1", 500_000]);
    if (url.endsWith("-index.htm")) return index(["notice.htm", "EX-99.1", 20_000], ["p.jpg", "GRAPHIC", 7e6]);
    return url.endsWith("/r.htm") ? `<table>${row("", "Q3 2026", "Q3 2025")}${row("Revenue", "220,000", "160,000")}</table>` : "<p>Bought back</p>";
  };
  const read = await readRelease(7, sixKs(page([...notices, ["6-K", "2026-11-05", "", 600_000]])), "2026-09-30", text);
  assert.deepEqual([read.pairs.sales.map((p) => p.now), read.filing], [[220_000], "https://www.sec.gov/Archives/edgar/data/7/0266/0-26-6-index.htm"]);
  assert.equal(asked.filter((url) => url.endsWith("/r.htm")).length, 1);
  assert.equal(asked.length, new Set(asked).size, "no page is asked for twice");
});

test("whoever has no figures in the latest two quarters isn't asked about the others", async () => {
  const filings = sixKs(page([["6-K", "2026-08-20", "2026-06-30", 500], ["6-K", "2026-05-20", "2026-03-31", 500], ["6-K", "2026-11-05", "2026-09-30", 500]]));
  const half = `<table>${row("", "Six months ended June 30, 2026", "Six months ended June 30, 2025")}${row("Revenue", "9,000", "8,000")}</table>`;
  const releases = await releasesOf({ cik: 7, years: [{ end: "2025-12-31", sales: 1, profit: null, eps: null }] }, filings, async (url) => (url.endsWith("-index.htm") ? index(["r.htm", "EX-99.1", 50_000]) : half), "2026-12-23");
  assert.deepEqual(releases.map((r) => [r.end, r.filing]), [["2026-09-30", null], ["2026-06-30", null]]);
});

/** A company whose filings each have one page, by the end of the period they're about. */
const reading = (pages: Record<string, string>, yearEnd: string, today = "2026-12-23") => {
  const about = Object.keys(pages), later = (end: string) => new Date(Date.parse(end) + 40 * 86_400_000).toISOString().slice(0, 10);
  return releasesOf({ cik: 7, years: [{ end: yearEnd, sales: 1, profit: null, eps: null }] }, sixKs(page(about.map((end) => ["6-K", later(end), end, 500]))),
    async (url) => (url.endsWith("-index.htm") ? index(["r.htm", "EX-99.1", 50_000]) : pages[about[Number(/0-?26-?(\d+)/.exec(url)![1])]!]!), today);
};
const months = (name: string, day: string) => `<table>${row("", `${name} ended ${day}, 2026`, `${name} ended ${day}, 2025`)}${row("Revenue", "9,000", "8,000")}</table>`;

test("whoever gives six months and nothing of a quarter reports by half-years", async () => {
  const half = months("Six months", "June 30"), of = async (pages: Record<string, string>) => isByHalves(await reading(pages, "2025-12-31"));
  assert.equal(await of({ "2026-06-30": half }), true);
  assert.equal(await of({ "2026-06-30": `${half}<p>A dividend for the quarter ended June 30</p>` }), true, "a word about a quarter now and then");
  assert.equal(await of({ "2026-06-30": half + months("Three months", "June 30") }), false);
  assert.equal(await of({ "2026-06-30": half, "2026-09-30": months("Three months", "September 30") }), false);
  // Quarters in a form that can't be read: as a picture, or with a heading in pieces.
  assert.equal(await of({ "2026-06-30": half, "2026-09-30": "<p>Three months ended</p><p>The quarter&nbsp;ended</p><p>for the <b>three</b> months ended</p>" }), false);
  assert.equal(await of({ "2026-06-30": "<p>See the pictures</p>" }), false, "nothing says so");
});

test("with a fiscal year that ends in June the half-year is looked for further back", async () => {
  const releases = await reading({ "2025-12-31": months("Six months", "December 31").replaceAll("2025", "2024").replaceAll("2026", "2025"), "2026-06-30": "<p>The year</p>" }, "2026-06-30");
  assert.deepEqual(releases.map((r) => r.end), ["2026-09-30", "2026-06-30", "2025-12-31"]);
  assert.equal(isByHalves(releases), true);
});

test("a profit that belongs to another number of shares isn't the company's, even if it adds up", () => {
  const ends = ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31"], pair = (label: string, now: number, before: number) => [{ label, now, before, step: 1 }];
  const releases = (profits: number[]) => ends.map((end, i) => ({ end, nine: { sales: [], profit: [], eps: [] },
    pairs: { sales: pair("revenue", i === 3 ? 5000 : 9000, 5000), profit: pair("net income", profits[i]!, 500), eps: [{ label: "diluted", now: i === 3 ? 1 : 1.1, before: 1, step: 0.01 }] } }));
  const year = { end: "2025-12-31", sales: 20e6, profit: 2e6, eps: 4 };
  const found = foundIn(releases([550, 560, 540, 500]), year), other = foundIn(releases([550, 200, 540, 500]), year);
  assert.equal(typeof found.profit === "object" && found.profit.quarters.length, 3);
  assert.equal(other.profit, "doesn't fit the shares");
  assert.equal(typeof other.eps, "object");
});

test("earnings per share that don't add up are proven by the profit and the year's number of shares", () => {
  const none = { sales: [], profit: [], eps: [] }, ends = ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31"];
  const releases = (label: string) => ends.map((end, i) => ({ end, nine: none, pairs: {
    sales: [{ label: "revenue", now: i === 3 ? 5000 : 9000, before: 5000, step: 1 }], profit: [{ label: "net income", now: i === 3 ? 500 : 550, before: 500, step: 1 }],
    // The last quarter isn't given, as with many.
    eps: i === 3 ? [] : [{ label, now: 1.07, before: 1.02, step: 0.01 }, { label: "diluted", now: 510_000, before: 495_000, step: 1 }],
  } }));
  const year = { end: "2025-12-31", sales: 20e6, profit: 2e6, eps: 4 }, { eps } = foundIn(releases("diluted"), year);
  assert.deepEqual(eps, { by: "shares", scale: 1, quarters: ends.slice(0, 3).map((end) => ({ end, now: 1.07, before: 1.02 })) });
  assert.equal(foundIn(releases("adjusted diluted"), year).eps, "a quarter is missing");
  assert.equal(foundIn(releases("diluted"), { ...year, eps: 1 }).eps, "a quarter is missing", "per ordinary share, where the release has it per ADS of four");
});

test("asked for are companies with a recent year and no quarters of late", () => {
  const data = (quarters: { end: string }[], end: string, more = {}) => JSON.stringify({ quarters, years: [{ end: "2023-12-31", sales: 4, eps: 1 }, { end, sales: 200, margin: 10, eps: 2 }, { end: "2026-12-31", sales: null, eps: null }], ...more });
  const all = abroad([{ symbol: "A", data: data([{ end: "2026-09-30" }], "2025-12-31") }, { symbol: "AZN", data: data([{ end: "2025-06-30" }], "2025-12-31") }, { symbol: "OLD", data: data([], "2024-12-31") }, { symbol: "TSM", data: data([], "2025-12-31", { currency: "TWD" }) }], "2026-12-23");
  assert.deepEqual([...all.keys()], ["AZN", "TSM"]);
  assert.deepEqual([...all].slice(1), [["TSM", { currency: "TWD", years: [{ end: "2025-12-31", sales: 200, profit: 20, eps: 2 }, { end: "2023-12-31", sales: 4, profit: null, eps: 1 }] }]]);
});
