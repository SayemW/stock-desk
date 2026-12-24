import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { read, type Kept } from "../scripts/all-facts.ts";
import { collect } from "../src/server/fact-values.ts";

const fact = (val: number) => ({ start: "2025-01-01", end: "2025-12-31", val, accn: "a-1", fy: 2025, fp: "FY", form: "10-K", filed: "2026-02-20", frame: "CY2025" });
const amounts = (unit: string, ...values: number[]) => ({ label: "A label", description: "Words", units: { [unit]: values.map(fact) } });

test("of SEC's archive, each company with a ticker keeps its facts for the labels wanted, in SEC's own form", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "all-facts-")), file = (cik: string, text: string) => { writeFileSync(join(dir, `CIK${cik}.json`), text); return join(dir, `CIK${cik}.json`); };
  t.after(() => rmSync(dir, { recursive: true }));
  const files = [
    file("0000000001", JSON.stringify({ cik: 1, entityName: "ONE", facts: { "us-gaap": { Revenues: amounts("EUR", 100), Goodwill: amounts("EUR", 7) } } })),
    file("0000000002", JSON.stringify({ cik: 2, entityName: "TWO", facts: { "us-gaap": { Goodwill: amounts("USD", 7) } } })),
    file("0000000003", "{ cut"),
    file("0000000005", JSON.stringify({ cik: 5, entityName: "NO TICKER", facts: { "us-gaap": { Revenues: amounts("USD", 5) } } })),
  ];
  execFileSync("zip", ["-q", "-j", join(dir, "companyfacts.zip"), ...files]);
  writeFileSync(join(dir, "tickers.json"), JSON.stringify({ ONE: 1, "ONE-B": 1, TWO: 2, THREE: 3, FOUR: 4 }));
  assert.deepEqual(read(dir), { kept: 1, "without a file": 1, "without these labels": 1, unreadable: 1 });
  const lines = gunzipSync(readFileSync(join(dir, "facts.jsonl.gz"))).toString().trim().split("\n").map((l) => JSON.parse(l) as Kept);
  assert.deepEqual(lines, [{ cik: 1, tickers: ["ONE", "ONE-B"], name: "ONE", currency: "EUR", facts: {
    "us-gaap": { Revenues: { units: { EUR: [{ start: "2025-01-01", end: "2025-12-31", val: 100, filed: "2026-02-20", accn: "a-1", form: "10-K" }] } } }, "ifrs-full": {}, dei: {},
  } }]);
  assert.equal(collect(lines[0]!, ["us-gaap:Revenues"], lines[0]!.currency, null)[0]!.val, 100);
});
