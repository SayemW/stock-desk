import assert from "node:assert/strict";
import test from "node:test";
import type { Financials, Period } from "../src/shared/types.ts";
import { lacking, ratingLines, unknown } from "../src/web/ratings.ts";

const valueOf = (label: string, lines: ReturnType<typeof ratingLines>) => lines.find((l) => l.label === label);

test("every rating has one line, with the two shorter RS Ratings together on one", () => {
  const lines = ratingLines({ strength12: 88, strength6: 91, strength3: 7, combined: 90, earnings: 71, industryRating: 64, pressure: "B+", business: "A", steadiness: 55 });
  assert.deepEqual(lines.map((l) => l.value), ["88", "91 / 7", "90", "71", "64", "B+", "A", "55"]);
});

test("a rating that isn't there is a dash, and says why where that's known", () => {
  const none = ratingLines({ strength12: null }, "too few quarters");
  assert.equal(valueOf("RS Rating", none)?.value, "—");
  assert.equal(valueOf("RS 6 mo / RS 3 mo", none)?.value, "— / —");
  assert.equal(valueOf("EPS Rating", none)?.title, "No EPS Rating: too few quarters.");
  assert.equal(valueOf("EPS Rating", ratingLines({ earnings: 50 }, "too few quarters"))?.title, undefined);
});

test("only reports missing within the years shown are named", () => {
  const years = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026].map((y) => ({ end: `${y}-06-30` }) as Period);
  const missing = [{ form: "10-K", end: "2019-06-30", filed: "2019-08-20" }, { form: "10-Q", end: "2026-03-31", filed: "2026-05-08" }];
  const figures: Financials = { quarters: [], years, note: null, missing };
  assert.equal(lacking(figures), "SEC's data lacks the 10-Q for Mar 2026 (filed 2026-05-08).");
  assert.equal(lacking({ ...figures, missing: undefined! }), "");
});

test("a line counts as unknown only when none of its figures is there", () => {
  const known = (values: Parameters<typeof ratingLines>[0]) => ratingLines(values).filter((l) => !unknown(l)).map((l) => l.label);
  assert.deepEqual(known({}), []);
  assert.deepEqual(known({ strength3: 40, pressure: "B-", business: "A" }), ["RS 6 mo / RS 3 mo", "Accum/Dist", "Sales, margins, ROE"]);
});
