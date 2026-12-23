import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { jsonFile } from "../scripts/daily-files.ts";
import { archives, checkQuarters } from "../scripts/owner-counts.ts";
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
function archive(folder: string, reports: Report[]): string {
  const rows: Record<string, string[][]> = {
    SUBMISSION: [["ACCESSION_NUMBER", "FILING_DATE", "SUB_TYPE", "REPORT_DATE"]],
    REGISTRANT: [["ACCESSION_NUMBER", "CIK", "REGISTRANT_NAME"]],
    FUND_REPORTED_INFO: [["ACCESSION_NUMBER", "SERIES_NAME", "SERIES_ID"]],
    FUND_REPORTED_HOLDING: [["ACCESSION_NUMBER", "HOLDING_ID", "ISSUER_CUSIP", "BALANCE", "UNIT", "PERCENTAGE", "PAYOFF_PROFILE", "ASSET_CAT"]],
    IDENTIFIERS: [["HOLDING_ID", "IDENTIFIERS_ID", "IDENTIFIER_TICKER"]],
  };
  let id = 0;
  for (const { id: accession, day, filed = "20-AUG-2026", sub = "NPORT-P", series = "", cik = "1", name = "", holds } of reports) {
    rows.SUBMISSION!.push([accession, filed, sub, day]);
    rows.REGISTRANT!.push([accession, cik, `Trust ${cik}`]);
    rows.FUND_REPORTED_INFO!.push([accession, name, series]);
    for (const [cusip, shares, ticker, more = {}] of holds) {
      const { unit = "NS", side = "Long", kind = "EC" } = more;
      rows.FUND_REPORTED_HOLDING!.push([accession, String(++id), cusip, String(shares), unit, "1.5", side, kind]);
      if (ticker) rows.IDENTIFIERS!.push([String(id), String(id), ticker]);
    }
  }
  for (const [name, lines] of Object.entries(rows)) writeFileSync(join(folder, `${name}.tsv`), lines.map((l) => l.join("\t") + "\n").join(""));
  const zip = join(folder, "archive.zip");
  execFileSync("zip", ["-q", "-j", zip, ...Object.keys(rows).map((n) => join(folder, `${n}.tsv`))]);
  return zip;
}

const A = "111111111", B = "222222222", C = "333333333";

test("counting: a fund's latest report near the quarter's end, trusts without a series, and tickers most agree on", async (t) => {
  const made = await import("../scripts/owners.ts").catch(() => null);
  if (!made) return t.skip("DuckDB isn't there");
  const dir = mkdtempSync(join(tmpdir(), "stock-desk-funds-"));
  const quarter = async (day: string, reports: Report[]) => {
    const folder = join(dir, `in-${day}`);
    mkdirSync(folder);
    await made.count(day, archive(folder, reports), folder, join(dir, `positions-${day}.parquet`));
  };
  await quarter("2026-06-30", [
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
  ]);
  await quarter("2026-03-31", [
    { id: "a", day: "31-MAR-2026", series: "S1", name: "One", holds: [[A, 80, "OLD"]] },
    { id: "b", day: "31-MAR-2026", series: "S2", name: "Two", holds: [[A, 90, "OLD"], [C, 5, "XX"]] },
    { id: "c", day: "31-MAR-2026", series: "S3", name: "Three", holds: [[C, 5, "YY"]] },
  ]);
  const { quarters, stocks } = await made.together(dir);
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
