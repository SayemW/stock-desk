import assert from "node:assert/strict";
import { test } from "node:test";
import { periodsOf, reportsIn, type Page } from "../scripts/interim-look.ts";

test("only reports from abroad since the day count, marked by either column", () => {
  const page: Page = {
    form: ["6-K", "424B2", "6-K", "40-F", "6-K"], accessionNumber: ["a", "b", "c", "d", "e"],
    filingDate: ["2026-08-25", "2026-08-01", "2026-05-27", "2026-01-02", "2025-12-30"], reportDate: ["2026-07-31", "", "", "2025-10-31", ""],
    primaryDocument: ["a.htm", "b.htm", "c.htm", "d.htm", "e.htm"], isXBRL: [1, 1, 0, 1, 1], isInlineXBRL: [1, 1, 0, 0, 1],
  };
  assert.deepEqual(reportsIn(page).map((r) => [r.form, r.accn, r.about, r.isMarked]), [["6-K", "a", "2026-07-31", true], ["6-K", "c", "", false], ["40-F", "d", "2025-10-31", true]]);
});

test("a report's newest period of each length is told, and nothing of another report's", () => {
  const fact = (accn: string, start: string | undefined, end: string) => ({ ...(start && { start }), end, val: 1, filed: "2026-08-25", accn, form: "6-K" });
  const units = { CAD: [
    fact("a", "2025-05-01", "2025-07-31"), fact("a", "2026-05-01", "2026-07-31"), fact("a", "2025-11-01", "2026-07-31"),
    fact("a", undefined, "2026-07-31"), fact("b", "2026-08-01", "2026-10-31"),
  ] };
  const data = { facts: { "ifrs-full": { Revenue: { units } }, dei: { Other: { units: { shares: [fact("c", "2026-05-01", "2026-07-31")] } } } } };
  assert.deepEqual(periodsOf(data, "a"), ["3 months to 2026-07-31", "9 months to 2026-07-31"]);
  assert.deepEqual(periodsOf(data, "c"), []);
});
