import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { jsonFile } from "../scripts/daily-files.ts";
import { archives, checkQuarters, checkShared, ownerFile } from "../scripts/owner-counts.ts";
import { positionsOf } from "../scripts/owner-releases.ts";
import { ownersShown, type OwnerFile, type StockOwners } from "../src/shared/owners.ts";

/** Stands in for the project's releases. */
const site = new Map<string, Buffer | string>();
const server = createServer((req, res) => {
  const found = site.get(req.url!);
  res.writeHead(found ? 200 : 404).end(found);
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
server.unref();
process.env.PUBLISHED = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const { owners, storeOwners, takeOwners, updateOwners } = await import("../src/server/owners.ts");
const { db } = await import("../src/server/db.ts");

test("SEC's page gives the newest eight files, each of the quarter before the one it was filed in", () => {
  const link = (name: string) => `<a href="/files/dera/data/form-n-port-data-sets/${name}">x</a>`;
  const page = ["2025q4", "2026q1", "2026q3", "2026q2"].map((q) => link(`${q}_nport.zip`)).join() + link("nport_readme.pdf");
  assert.deepEqual(archives(page).map((a) => a.day), ["2026-06-30", "2026-03-31", "2025-12-31", "2025-09-30"]);
  assert.equal(archives(page)[0]!.path, "/files/dera/data/form-n-port-data-sets/2026q3_nport.zip");
  const years = [2024, 2025, 2026].flatMap((y) => [1, 2, 3, 4].map((q) => link(`${y}q${q}_nport.zip`)));
  assert.equal(archives(years.join()).length, 8);
});

test("a quarter with far fewer funds than the next to it isn't taken for whole", () => {
  const quarter = (day: string, funds: number) => ({ day, funds });
  checkQuarters([quarter("2026-06-30", 9000), quarter("2026-03-31", 8000)], 5000);
  assert.throws(() => checkQuarters([quarter("2026-06-30", 9000), quarter("2026-03-31", 5000)], 5000), /2026-03-31/);
  assert.throws(() => checkQuarters([quarter("2026-06-30", 900)], 5000));
});

const QUARTERS = [{ day: "2026-06-30", funds: 10 }, { day: "2026-03-31", funds: 9 }];
const stock = (shares: StockOwners["shares"], largest: StockOwners["largest"] = []): StockOwners => ({ funds: [3, 2], shares, largest });

test("shares from before a split are put on today's, by the month each fund reported", () => {
  const splits = [{ date: "2026-04-15", ratio: 4 }], counts = [{ from: "2026-05-05", shares: 1000 }, { from: "2026-08-05", shares: 1000 }];
  const shown = ownersShown(QUARTERS, [{ stock: stock([[0, 400, 0], [10, 20, 100]], [["Fund", 1, [100, 50], 2.5]]), splits, counts }]);
  // April's reports are already on the new shares, February's and March's aren't.
  assert.deepEqual(shown.quarters.map((q) => Math.round(q.held!)), [40, 22]);
  assert.deepEqual(shown.largest, [{ name: "Fund", percent: 2.5, shares: [100, 50] }]);
  const march = ownersShown(QUARTERS, [{ stock: stock([null, null], [["Fund", 0, [100, 50], 2.5]]), splits, counts }]);
  assert.deepEqual(march.largest[0]!.shares, [100, 200]);
});

test("the part of the company is of all its classes, and left out where it can't be right", () => {
  const counts = [{ from: "2026-08-05", shares: 1000 }], a = { stock: stock([[0, 300, 0], [0, 300, 0]]), splits: [], counts };
  const held = (...rest: typeof a[]) => ownersShown(QUARTERS, [a, ...rest]).quarters.map((q) => q.held);
  assert.deepEqual(held(), [30, 30]);
  assert.deepEqual(held(a), [60, 60]);
  assert.deepEqual(held(a, a, a), [null, null], "over 100%");
  const none = { ...a, counts: [{ from: "2025-01-05", shares: 1000 }] };
  assert.deepEqual(ownersShown(QUARTERS, [none]).quarters.map((q) => q.held), [null, null], "a count of long ago");
  // Reorganised between May and August: March is still of the old shares, and June of either.
  const reorganised = { ...a, counts: [{ from: "2026-02-20", shares: 2500 }, { from: "2026-05-05", shares: 2500 }, { from: "2026-08-05", shares: 1000 }] };
  assert.deepEqual(ownersShown(QUARTERS, [reorganised]).quarters.map((q) => q.held), [null, 12]);
  // Shares given out for another company in May: June can't be told, as the count was taken before or after it.
  const merged = { ...a, counts: [{ from: "2026-02-20", shares: 1000 }, { from: "2026-05-05", shares: 1000 }, { from: "2026-08-05", shares: 1200 }] };
  assert.deepEqual(ownersShown(QUARTERS, [merged]).quarters.map((q) => q.held), [null, 30]);
});

test("a new file takes the old one's place whole, or not at all", async () => {
  const file: OwnerFile = { quarters: QUARTERS, stocks: { AAPL: stock([[0, 5, 0], null], [["Fund", 0, [5, 0], 1]]) } };
  storeOwners(file, "one");
  const shown = await owners("AAPL");
  assert.deepEqual(shown.quarters.map((q) => [q.day, q.funds, q.all]), [["2026-06-30", 3, 10], ["2026-03-31", 2, 9]]);
  assert.equal(shown.largest[0]!.name, "Fund");
  assert.deepEqual((await owners("MSFT")).quarters.map((q) => q.funds), [null, null]);
  assert.throws(() => storeOwners({ quarters: [QUARTERS[0]!, QUARTERS[0]!], stocks: file.stocks }, "two"));
  assert.throws(() => storeOwners({ quarters: QUARTERS, stocks: {} }, "two"));
  assert.equal(db.prepare("SELECT sha256 FROM owner_file").get()!.sha256, "one");
  assert.equal(db.prepare("SELECT count(*) AS n FROM owner_counts").get()!.n, 2);
});

test("the published counts are taken once, and a broken download changes nothing", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal(await updateOwners(), false, "nothing published");
  assert.equal(await takeOwners(), false, "which is no fault");
  const dir = mkdtempSync(join(tmpdir(), "stock-desk-published-"));
  const publish = async (name: string, funds: number) => {
    const packed = await jsonFile(name, { quarters: QUARTERS, stocks: { AAPL: { ...stock([null, null]), funds: [funds, 1] } } }, dir);
    site.set("/download/owners/manifest.json", JSON.stringify(packed));
    site.set(`/download/owners/${packed.name}`, readFileSync(join(dir, packed.name)));
    return packed;
  };
  const funds = async () => (await owners("AAPL")).quarters[0]!.funds;
  await publish("owners-1", 7);
  assert.equal(await updateOwners(), true);
  assert.equal(await funds(), 7);
  assert.equal(await updateOwners(), false, "the same again");
  const { name } = await publish("owners-2", 8);
  site.set(`/download/owners/${name}`, "something else");
  assert.equal(await updateOwners(), false);
  await assert.rejects(takeOwners());
  assert.equal(await funds(), 7);
});

type Report = { id: string; day: string; filed?: string; sub?: string; series?: string; cik?: string; name?: string; holds: [cusip: string, shares: number, ticker: string, more?: Record<string, string>][] };

/** SEC's five files with these reports, zipped as SEC does. */
function archive(folder: string, reports: Report[]): void {
  const rows: Record<string, string[][]> = {
    SUBMISSION: [["ACCESSION_NUMBER", "FILING_DATE", "SUB_TYPE", "REPORT_DATE"]],
    REGISTRANT: [["ACCESSION_NUMBER", "CIK", "REGISTRANT_NAME"]],
    FUND_REPORTED_INFO: [["ACCESSION_NUMBER", "SERIES_NAME", "SERIES_ID"]],
    FUND_REPORTED_HOLDING: [["ACCESSION_NUMBER", "HOLDING_ID", "ISSUER_CUSIP", "BALANCE", "UNIT", "PERCENTAGE", "PAYOFF_PROFILE", "ASSET_CAT", "CURRENCY_CODE", "CURRENCY_VALUE"]],
    IDENTIFIERS: [["HOLDING_ID", "IDENTIFIERS_ID", "IDENTIFIER_ISIN", "IDENTIFIER_TICKER"]],
  };
  let id = 0;
  for (const { id: accession, day, filed = "20-AUG-2026", sub = "NPORT-P", series = "", cik = "1", name = "", holds } of reports) {
    rows.SUBMISSION!.push([accession, filed, sub, day]);
    rows.REGISTRANT!.push([accession, cik, `Trust ${cik}`]);
    rows.FUND_REPORTED_INFO!.push([accession, name, series]);
    for (const [cusip, shares, ticker, more] of holds) {
      const { unit, side, kind, currency, price, isin } = { unit: "NS", side: "Long", kind: "EC", currency: "USD", price: "10", isin: "", ...more };
      rows.FUND_REPORTED_HOLDING!.push([accession, String(++id), cusip, String(shares), unit, "1.5", side, kind, currency, String(shares * Number(price))]);
      if (ticker || isin) rows.IDENTIFIERS!.push([String(id), String(id), isin, ticker]);
    }
  }
  for (const [name, lines] of Object.entries(rows)) writeFileSync(join(folder, `${name}.tsv`), lines.map((l) => l.join("\t") + "\n").join(""));
  execFileSync("zip", ["-q", "-j", join(folder, "archive.zip"), ...Object.keys(rows).map((n) => join(folder, `${n}.tsv`))]);
}

const A = "111111111", B = "222222222", C = "333333333";

/** Counts these quarters in a new folder, and all of them together. */
async function counting(reports: Record<string, Report[]>, tickers: string[] = []): Promise<OwnerFile | null> {
  const made = await import("../scripts/owners.ts").catch(() => null);
  if (!made) return null;
  const dir = mkdtempSync(join(tmpdir(), "stock-desk-funds-"));
  for (const [day, of] of Object.entries(reports)) {
    const folder = join(dir, `in-${day}`);
    mkdirSync(folder);
    archive(folder, of);
    await made.count(day, folder, join(dir, positionsOf(day)), tickers);
  }
  return made.together(dir);
}

test("counting: a fund's latest report near the quarter's end, trusts without a series, and tickers most agree on", async (t) => {
  const june: Report[] = [
    { id: "a", day: "30-JUN-2026", series: "S1", name: 'The "One" Fund', holds: [[A, 100, "new"], [A, 50, ""], [B, 7, "BF/B"]] },
    { id: "b", day: "30-JUN-2026", series: "S2", name: "Two", holds: [[A, 70, "NEW"], [B, 9, "BF-B"], [C, 1, "CCC"]] },
    // Put right by a later report of the same day.
    { id: "c", day: "30-JUN-2026", series: "S3", name: "Three", holds: [[A, 1, "NEW"]] },
    { id: "d", day: "30-JUN-2026", series: "S3", name: "Three", sub: "NPORT-P/A", filed: "28-AUG-2026", holds: [[A, 30, "NEW"]] },
    // Its own quarters end in May; the one of July is of its next month.
    { id: "e", day: "31-MAY-2026", series: "S4", name: "Four", filed: "20-JUL-2026", holds: [[A, 20, ""]] },
    { id: "f", day: "31-JUL-2026", series: "S5", name: "Five", filed: "20-SEP-2026", holds: [[A, 10, ""]] },
    { id: "g", day: "30-APR-2026", series: "S6", name: "Too early", filed: "02-JUL-2026", holds: [[A, 999, "NEW"]] },
    // Two trusts, as SPY is: no series number.
    { id: "h", day: "30-JUN-2026", cik: "0000884394", holds: [[A, 500, "NEW"]] },
    { id: "i", day: "30-JUN-2026", cik: "0000000002", series: "N/A", name: "N/A", holds: [[A, 400, "NEW"]] },
    // None of these is a share that the fund has.
    { id: "j", day: "30-JUN-2026", series: "S7", name: "Seven", holds: [[A, 5, "NEW", { side: "Short" }], [A, 5, "NEW", { unit: "PA" }], [A, 5, "NEW", { kind: "DE" }], [A, 0, "NEW"]] },
  ], march: Report[] = [
    { id: "a", day: "31-MAR-2026", series: "S1", name: "One", holds: [[A, 80, "OLD"]] },
    { id: "b", day: "31-MAR-2026", series: "S2", name: "Two", holds: [[A, 90, "OLD"], [C, 5, "XX"]] },
    { id: "c", day: "31-MAR-2026", series: "S3", name: "Three", holds: [[C, 5, "YY"]] },
  ];
  const all = await counting({ "2026-06-30": june, "2026-03-31": march });
  if (!all) return t.skip("DuckDB isn't there");
  const { quarters, stocks } = all;
  assert.deepEqual(quarters, [{ day: "2026-06-30", funds: 7 }, { day: "2026-03-31", funds: 2 }]);
  // One fund alone, or funds that don't agree, tell no ticker. Last quarter's name counts for today's.
  assert.deepEqual(Object.keys(stocks), ["BF.B", "NEW"]);
  assert.deepEqual(stocks.NEW!.funds, [7, 2]);
  assert.deepEqual(stocks.NEW!.shares, [[20, 1150, 10], [0, 170, 0]]);
  assert.deepEqual(stocks.NEW!.largest, [
    ["Trust 0000884394", 0, [500, 0], 1.5], ["Trust 0000000002", 0, [400, 0], 1.5], ['The "One" Fund', 0, [150, 80], 3],
    ["Two", 0, [70, 90], 1.5], ["Three", 0, [30, 0], 1.5], ["Four", -1, [20, 0], 1.5], ["Five", 1, [10, 0], 1.5],
  ]);
});

/** So many funds, each with these. */
const funds = (from: number, many: number, holds: Report["holds"], day = "30-JUN-2026"): Report[] =>
  Array.from({ length: many }, (_, i) => ({ id: `${day}-${from + i}`, day, series: `S${from + i}`, name: `Fund ${from + i}`, holds }));

test("counting: a company abroad with the same ticker is left out, and shares held from abroad count", async (t) => {
  const toronto = { currency: "CAD" }, all = await counting({ "2026-06-30": [
    ...funds(1, 5, [[A, 100, "KEY"], [B, 10, "RY"]]),
    // The other KEY; one fund reports all it has in dollars.
    ...funds(10, 40, [[C, 7, "KEY", toronto]]), ...funds(50, 1, [[C, 7, "KEY"]]),
    // Another one, of which some have it in dollars and don't say its ticker, beside a small stock here.
    ...funds(200, 5, [["666666666", 1, "SUN"]]), ...funds(210, 4, [["777777777", 9, ""]]), ...funds(220, 96, [["777777777", 9, "SUN", toronto]]),
    // The same shares of Royal Bank, bought in Toronto, and one that has another ticker there.
    ...funds(60, 20, [[B, 1, "RY", toronto], ["444444444", 2, "CCO", toronto]]), ...funds(80, 3, [["444444444", 3, "CCJ"]]),
    // Those who have it in dollars don't say its ticker, the others do.
    ...funds(90, 3, [["555555555", 1, ""]]), ...funds(95, 3, [["555555555", 1, "LSPD", toronto]]),
  ] });
  if (!all) return t.skip("DuckDB isn't there");
  assert.deepEqual(Object.fromEntries(Object.entries(all.stocks).map(([s, o]) => [s, [o.funds[0], o.shares[0]![1]]])), { CCJ: [23, 49], KEY: [5, 500], LSPD: [6, 6], RY: [25, 70], SUN: [5, 5] });
});

test("counting: where a fund gives no CUSIP, the ISIN tells the stock", async (t) => {
  const linde = { isin: "IE000S9YS762" }, L = "G54950103";
  const all = await counting({ "2026-06-30": [
    // Most give only the ISIN of a company abroad, some both, and one a wrong CUSIP beside it.
    ...funds(1, 3, [[L, 10, "LIN", linde]]), ...funds(10, 6, [["N/A", 1, "", linde]]), ...funds(20, 4, [["000000000", 2, "LIN", linde]]), ...funds(30, 1, [[C, 5, "", linde]]),
    // The ISIN of a company here has its CUSIP inside.
    ...funds(40, 2, [["037833100", 7, "AAPL"]]), ...funds(50, 1, [["", 1, "", { isin: "us0378331005" }]]),
    // Nobody gives a CUSIP, and one gives neither.
    ...funds(60, 3, [["N/A", 4, "KEN", { isin: "SG9999012629" }]]), ...funds(70, 1, [["N/A", 100, "KEN"]]),
  ] });
  if (!all) return t.skip("DuckDB isn't there");
  assert.deepEqual(Object.fromEntries(Object.entries(all.stocks).map(([s, o]) => [s, [o.funds[0], o.shares[0]![1]]])), { AAPL: [3, 15], KEN: [3, 12], LIN: [13, 44] });
});

test("counting: shares at home aren't those in New York, though some funds mix up their numbers", async (t) => {
  const home = { isin: "TW0002330008", price: "2" };
  const all = await counting({ "2026-06-30": [...funds(1, 50, [[A, 10, "TSM"]]), ...funds(100, 200, [["N/A", 10, "", home]]), ...funds(400, 2, [[A, 10, "", home]])] });
  if (!all) return t.skip("DuckDB isn't there");
  assert.deepEqual([all.stocks.TSM!.funds[0], all.stocks.TSM!.shares[0]![1]], [52, 520]);
});

test("counting: what is worth next to nothing beside the stock's price isn't the stock", async (t) => {
  const written = { price: "0.0001" }, all = await counting({ "2026-06-30": [
    // Another company with the ticker, written down, and a fund's slip: a million shares for a few dollars.
    ...funds(1, 5, [[A, 10, "ALRS"]]), ...funds(10, 8, [[B, 900, "ALRS", written]]), ...funds(20, 1, [[A, 1e6, "", written]]),
    // From before a reverse split of 1 for 25, reported a month earlier.
    ...funds(30, 5, [[C, 1, "ADV"]]), ...funds(40, 1, [[C, 25, "ADV", { price: "0.4" }]]),
  ] }, ["ADV", "ALRS"]);
  if (!all) return t.skip("DuckDB isn't there");
  assert.deepEqual(Object.fromEntries(Object.entries(all.stocks).map(([s, o]) => [s, [o.funds[0], o.shares[0]![1]]])), { ADV: [6, 30], ALRS: [5, 50] });
});

test("counting: under a new name a stock is found by today's ticker, though funds still use the old", async (t) => {
  const reports = { "2026-06-30": [...funds(1, 5, [[A, 1, "BNY"]]), ...funds(6, 9, [[A, 1, "BK"], [B, 1, "CCC"]]), ...funds(20, 1, [[B, 1, "BNY"]])], "2026-03-31": funds(1, 4, [[A, 1, "BK"]], "31-MAR-2026") };
  const of = async (tickers: string[]) => { const all = await counting(reports, tickers); return all && Object.fromEntries(Object.entries(all.stocks).map(([s, o]) => [s, o.funds])); };
  const now = await of(["BNY"]);
  if (!now) return t.skip("DuckDB isn't there");
  assert.deepEqual(now, { BNY: [14, 4], CCC: [10, null] });
  assert.deepEqual(await of([]), { BK: [null, 4], CCC: [10, null] }, "without the tickers of today");
});

test("counting: a ticker that another company had before starts with today's, and goes on where funds only got new shares", async (t) => {
  const [march, june] = ["31-MAR-2026", "30-JUN-2026"], [X, Y, Z, NEW, RIGHT] = ["444444444", "555555555", "666666666", "777777777", "888888888"];
  const all = await counting({
    "2026-03-31": [
      // Barnes had the ticker B, and Barrick was GOLD, which is a third company's now.
      ...funds(1, 20, [[A, 1, "B"]], march), ...funds(100, 20, [[B, 2, "GOLD"]], march), ...funds(200, 20, [[C, 3, "AMRK"]], march),
      // Moved abroad, with a new number for the same shares; and one that funds have a right of, too.
      // The receipts of another were changed for the shares themselves, which most funds had at home all along.
      ...funds(300, 20, [[X, 4, "AZN"]], march), ...funds(500, 20, [["TT1111111", 1, "TTE"]], march), ...funds(400, 9, [[Z, 5, "RNAC"], [RIGHT, 50, "RNAC", { price: "1" }]], march),
    ],
    "2026-06-30": [
      ...funds(100, 20, [[Y, 2, "B"]], june), ...funds(200, 20, [[C, 3, "GOLD"]], june), ...funds(300, 18, [[NEW, 4, "AZN"]], june),
      ...funds(400, 9, [[Z, 5, "RNAC"], [RIGHT, 50, "RNAC", { price: "1" }]], june), ...funds(500, 50, [["FF2222222", 1, "TTE"]], june),
    ],
  }, ["B", "GOLD", "AZN", "RNAC", "TTE"]);
  if (!all) return t.skip("DuckDB isn't there");
  assert.deepEqual(Object.fromEntries(Object.entries(all.stocks).map(([s, o]) => [s, o.shares.map((x) => x?.[1] ?? null)])), { AZN: [72, 80], B: [40, null], GOLD: [60, 60], RNAC: [45, 45], TTE: [50, null] });
});

test("a stock's first quarter waits until it was listed at its end", () => {
  const quarters = ["2026-06-30", "2026-03-31", "2025-12-31"].map((day) => ({ day, funds: 100 }));
  const row = (symbol: string, i: number, funds: number, shares: [number, number, number]) => ({ symbol, day: quarters[i]!.day, funds, shares });
  const { stocks } = ownerFile(quarters, [
    row("CNR", 0, 90, [1, 5, 2]), row("CNR", 1, 80, [1, 5, 2]), row("CNR", 2, 20, [0, 0, 2]),
    // The few funds of this one all report a month later, and this one came after the newest quarter.
    row("FEW", 0, 12, [0, 0, 2]), row("FEW", 1, 11, [0, 0, 2]), row("NEW", 0, 40, [0, 0, 9]),
  ], [2, 1, 0].map((i) => ({ symbol: "CNR", fund: "S1", day: quarters[i]!.day, name: "One", month: 0, shares: 10 - i, percent: 1 })).reverse());
  assert.deepEqual(stocks.CNR!.largest, [["One", 0, [10, 9], 1]], "compared only over quarters that are known");
  assert.deepEqual(Object.fromEntries(Object.entries(stocks).map(([s, o]) => [s, o.funds])), { CNR: [90, 80, null], FEW: [12, 11, null] });
});

test("counting stops where many tickers have two issuers at different prices", async (t) => {
  t.mock.method(console, "log", () => {});
  checkShared("2026-06-30", ["CLBK"]);
  assert.throws(() => checkShared("2026-06-30", Array.from({ length: 11 }, (_, i) => `S${i}`)), /11 tickers/);
  const pairs = (price: string): Report["holds"] => Array.from({ length: 11 }, (_, i) => [[`${100000 + i}AA1`, 1, `T${"ABCDEFGHIJK"[i]}`], [`${200000 + i}AA1`, 1, `T${"ABCDEFGHIJK"[i]}`, { price }]] as Report["holds"]).flat();
  if (!(await counting({ "2026-06-30": funds(1, 2, pairs("11")) }))) return t.skip("DuckDB isn't there");
  await assert.rejects(counting({ "2026-06-30": funds(1, 2, pairs("20")) }), /11 tickers/);
});
