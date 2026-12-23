import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { financials } from "../src/server/financials.ts";

const f = (end: string, val: number, filed: string, start = "2025-01-01") => ({ start, end, val, filed, form: end.endsWith("12-31") ? "10-K" : "10-Q" });
/** Sales of the fourth quarter of 2025, of what was filed under one name or two. */
const fourth = (Revenues: object[], more: object[] = []) => {
  const data = { facts: { "us-gaap": { Revenues: { units: { USD: Revenues } }, RevenueFromContractWithCustomerExcludingAssessedTax: { units: { USD: more } } } } } as unknown as CompanyFacts;
  return financials(data, []).quarters.find((q) => q.end === "2025-12-31")!.sales;
};
const NINE = "2025-09-30", YEAR = "2025-12-31";

test("a part sold after the year's report was filed doesn't get into the fourth quarter", () => {
  assert.equal(fourth([f(NINE, 5577, "2025-11-05"), f(YEAR, 7472, "2026-02-20"), f(NINE, 2108, "2026-11-04")]), 1895);
  // The later one can stand under another name.
  assert.equal(fourth([f(NINE, 545, "2026-11-04")], [f(NINE, 957, "2025-10-23"), f(YEAR, 1291, "2026-02-26")]), 334);
});

test("where the year was filed anew without the part, the nine months before that go with the year before that", () => {
  assert.equal(fourth([f(NINE, 19_965, "2025-11-12"), f(YEAR, 26_725, "2026-02-18"), f(YEAR, 22_019, "2027-02-18")]), 6760);
});

test("both filed anew stay as they are, and so does a large last quarter", () => {
  assert.equal(fourth([f(NINE, 21_600, "2025-11-10"), f(YEAR, 21_593, "2026-02-18"), f(NINE, 16_481, "2026-11-09")]), 5112);
  assert.equal(fourth([f(NINE, 3000, "2025-11-05"), f(YEAR, 8000, "2026-02-20"), f(NINE, 2950, "2026-11-04")]), 5050);
});

test("where the year was filed after the new nine months, a weak last quarter stays", () => {
  assert.equal(fourth([f(NINE, 1000, "2025-11-05"), f(YEAR, 1200, "2026-02-20"), f(NINE, 900, "2026-11-04"), f(YEAR, 1050, "2027-02-19")]), 150);
});

test("a payment filed as the last quarter's sales gives way to the year less nine months", () => {
  const nine = f(NINE, 12_547, "2025-11-05"), year = f(YEAR, 17_258, "2026-02-03"), last = (val: number) => [f(YEAR, val, "2026-02-03", "2025-10-01")];
  assert.equal(fourth(last(1500), [nine, year]), 4711);
  // One that is smaller by itself stays as filed.
  assert.equal(fourth(last(4000), [nine, year]), 4000);
});
