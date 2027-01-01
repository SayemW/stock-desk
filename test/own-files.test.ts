// Which reports' own files are asked for where a company gives its earnings per share by class of shares alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { ownFile } from "../src/server/filing-facts.ts";
import type { Report } from "../src/server/financials.ts";
import { withClassEps } from "../src/server/own-files.ts";

const report = (end: string, form = "10-Q"): Report => ({ accn: end, form, filed: end, end, file: ownFile(7, end, "our.htm") }) as Report;
const fact = (end: string) => ({ start: "2024-01-01", end, val: 1, accn: end, form: "10-Q", filed: end });

/** The reports asked for on a day, the newest first. Those before July 2025 and the three years' ones give it by class alone. */
async function asked(t: { mock: { method: typeof import("node:test").mock.method } }, day: string, reports: Report[]) {
  const whole = reports.filter((r) => r.end > "2025-06"), urls: string[] = [], clock = t.mock.method(Date, "now", () => Date.parse(day));
  const facts = { facts: { "us-gaap": { EarningsPerShareDiluted: { units: { "USD/shares": whole.map((r) => fact(r.end)) } }, Assets: { units: { USD: reports.map((r) => fact(r.end)) } } } } } as CompanyFacts;
  const found = await withClassEps(facts, reports, "GDDY", async ({ end }) => {
    urls.push(end);
    return { facts: {}, classes: { cover: { GDDY: "A" }, facts: { A: { facts: { "us-gaap": { EarningsPerShareDiluted: { units: { "USD/shares": [fact(end)] } } } } } } } };
  });
  clock.mock.restore();
  return { urls, had: found.facts!["us-gaap"]!.EarningsPerShareDiluted!.units["USD/shares"]!.map((f) => f.end).sort() };
}

test("whether a report is in reach goes by the newest one, and not by the day it's read on", async (t) => {
  const GDDY = [report("2026-09-30"), report("2026-06-30"), report("2026-03-31"), report("2025-12-31", "10-K"), report("2025-09-30"), report("2025-06-30"), report("2025-03-31"), report("2024-12-31", "10-K"), report("2024-09-30"), report("2024-06-28"), report("2021-12-31", "10-K")];
  // By 640 days from the day itself the report of March 2025 was left out from 31 December 2026 on, and with it the one of three years before.
  for (const day of ["2026-11-05", "2026-12-30T22:30:00Z", "2026-12-31T22:30:00Z", "2027-01-29"]) {
    const { urls, had } = await asked(t, day, GDDY);
    assert.deepEqual(urls, ["2025-03-31", "2024-12-31", "2024-09-30", "2021-12-31"], day);
    assert.equal(had.length, 10, "with the six that SEC's data has");
  }
  const year = report("2026-12-31", "10-K"), quarter = report("2027-03-31");
  assert.deepEqual((await asked(t, "2027-02-20", [year, ...GDDY])).urls, ["2025-03-31", "2024-12-31", "2021-12-31"], "the year's report is the ninth then");
  assert.deepEqual((await asked(t, "2027-05-20", [quarter, year, ...GDDY])).urls, ["2025-03-31", "2021-12-31"], "a newer one moves the reach on");
  assert.deepEqual((await asked(t, "2026-12-31", [report("2062-09-30"), ...GDDY])).urls[0], "2025-03-31", "a wrong day to come doesn't");
});
