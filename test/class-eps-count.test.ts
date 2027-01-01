// The count of what earnings per share by class would change: which companies and files, and that the second step asks nobody.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { answersFrom, filesWanted, keepAnswers, wantedIn } from "../scripts/class-eps-count.ts";

test("only companies without the earnings per share of a late period are looked at, with the splits known of them", () => {
  const db = new DatabaseSync(":memory:"), one = (eps: number | null) => ({ end: "2026-09-30", eps, sales: 1 });
  db.exec("CREATE TABLE companies (symbol TEXT, outcome TEXT, filed TEXT, data TEXT)");
  const put = (symbol: string, quarters: (number | null)[], years: (number | null)[], filed = "11 0-26-1 2026-11-05 []") =>
    db.prepare("INSERT INTO companies VALUES (?, 'ok', ?, ?)").run(symbol, filed, JSON.stringify({ quarters: quarters.map(one), years: years.map(one) }));
  put("ALL", [1, 1, 1, 1], [1, 1]);
  put("OLD", [null, 1, 1, 1, 1], [null, 1, 1]);
  put("V", [null, null], [null], '11 0-26-2 2026-10-27 [{"date":"2015-03-19","ratio":4}]');
  put("YEAR", [1, 1, 1, 1], [1, null]);
  assert.deepEqual(wantedIn(db), [{ symbol: "V", splits: [{ date: "2015-03-19", ratio: 4 }] }, { symbol: "YEAR", splits: [] }]);
  assert.deepEqual(wantedIn(db, new Set(["ALL", "NONE"])), [{ symbol: "ALL", splits: [] }], "a named one is looked at though it lacks none");
});

test("of a company the newest reports are read that don't give it for the company as a whole", () => {
  const filings = { form: ["10-Q", "8-K", "10-Q", "10-K", "10-Q", "10-Q", "10-Q"], accessionNumber: ["0-26-7", "0-26-6", "0-26-5", "0-26-4", "0-25-3", "0-25-2", "0-24-1"], reportDate: ["2026-09-30", "2026-09-30", "2026-06-30", "2025-12-31", "2025-09-30", "2025-06-30", "2024-06-30"], primaryDocument: Array<string>(7).fill("our.htm"), isInlineXBRL: Array<number>(7).fill(1) };
  const facts = { facts: { "us-gaap": { EarningsPerShareBasic: { units: { "USD/shares": [{ end: "2026-06-30", val: 1, filed: "2026-08-05", accn: "0-26-5" }] } } } } };
  assert.deepEqual(filesWanted(7, filings, facts, Date.parse("2026-10-20")).map((url) => url.split("/").slice(-2).join("/")), ["0267/our_htm.xml", "0264/our_htm.xml", "0253/our_htm.xml", "0252/our_htm.xml"]);
});

test("the yearly report of three years before the newest is read too, and of those between only what nine quarters reach", () => {
  const ends = ["2026-09-30", "2025-12-31", "2024-12-31", "2023-12-31", "2022-12-31", "2021-12-31"], filings = { form: ["10-Q", ...Array<string>(5).fill("10-K")], accessionNumber: ends.map((_, i) => `0-0-${i}`), reportDate: ends, primaryDocument: ends.map(() => "our.htm"), isInlineXBRL: ends.map(() => 1) };
  assert.deepEqual(filesWanted(7, filings, { facts: {} }, Date.parse("2026-12-29")).map((url) => url.split("/").at(-2)), ["000", "001", "002", "004"]);
});

test("what was answered is there again without asking, and the contact address isn't kept", async () => {
  const dir = mkdtempSync(join(tmpdir(), "class-eps-")), asked: string[] = [];
  const keep = keepAnswers(dir, async (url) => (asked.push(String(url)), String(url).endsWith("none") ? new Response("", { status: 404 }) : new Response("figures")));
  assert.equal(await (await keep("https://www.sec.gov/one", { headers: { "user-agent": "nobody@example.com" } })).text(), "figures");
  assert.equal((await keep("https://www.sec.gov/none")).status, 404);
  const unknown: string[] = [], later = answersFrom(dir, (url) => unknown.push(url));
  assert.deepEqual([await (await later("https://www.sec.gov/one")).text(), (await later("https://www.sec.gov/none")).status, (await later("https://www.sec.gov/two")).status], ["figures", 404, 404]);
  assert.deepEqual([unknown, asked.length], [["https://www.sec.gov/two"], 2], "only what was never asked is unknown");
  assert.equal(readdirSync(dir).some((name) => readFileSync(join(dir, name)).includes("nobody") || (readFileSync(join(dir, name)).length > 0 && gunzipSync(readFileSync(join(dir, name))).includes("nobody"))), false);
});
