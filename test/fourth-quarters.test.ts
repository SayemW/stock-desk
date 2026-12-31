// Which fourth quarters are taken from the companies' own releases, and what rests on them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asStored, sumsWith, takenFrom, withTaken, type Given } from "../src/shared/fourth-quarters.ts";
import { earnedIn } from "../src/shared/shown-eps.ts";
import type { Period } from "../src/shared/types.ts";

const period = (end: string, eps: number, more: Partial<Period> = {}): Period =>
  ({ start: "", end, eps, epsChange: null, epsDerived: false, sales: null, salesChange: null, salesDerived: false, announced: null, ...more });
const fourth = (end: string, eps: number, more: Partial<Period> = {}) => period(end, eps, { epsDerived: true, ...more });
const END = "2025-12-31", YEAR = [period(END, 4)];
/** What is taken for one fourth quarter, of a year that earned 4. */
const taken = (workedOut: Partial<Period> & { eps: number }, given: Omit<Given, "end">[], beside: Period[] = [], years = YEAR) =>
  takenFrom(given.map((g) => ({ end: END, ...g })), [...beside, fourth(END, workedOut.eps, workedOut)], years).get(END);

test("a fourth quarter is the release's where its year is the one that was filed", () => {
  assert.equal(taken({ eps: 1 }, [{ eps: 1.02, year: 4 }]), 1.02);
  assert.equal(taken({ eps: 1 }, [{ eps: 1.02, year: 4.3 }]), undefined, "a year put right since");
  assert.equal(taken({ eps: 1 }, [{ eps: 1.02, year: null }]), undefined, "a year that wasn't found");
  assert.equal(taken({ eps: 1 }, [{ eps: 1.02, year: 4 }], [], []), undefined, "no year of ours");
});

test("what a report or an estimate has stays", () => {
  const quarters = [period("2025-09-30", 1), fourth(END, 1, { epsEstimated: true }), fourth("2024-12-31", 1, { epsWorkedOut: true })];
  assert.equal(takenFrom(quarters.map(({ end }) => ({ end, eps: 1.01, year: 4 })), quarters, quarters.map(({ end }) => period(end, 4))).size, 0);
});

test("it has to be near ours: 3 cents or a tenth", () => {
  assert.deepEqual([1.1, 1.11, 0.9].map((eps) => taken({ eps: 1 }, [{ eps, year: 4 }])), [1.1, undefined, 0.9]);
  assert.deepEqual([0.08, 0.09].map((eps) => taken({ eps: 0.05 }, [{ eps, year: 4 }])), [0.08, undefined]);
});

test("a loss whose minus the reader lost isn't taken, though the release's year is right", () => {
  // GSI Technology: a loss of 0.13, which was read as 0.13.
  const third = period("2025-09-30", -0.15, { sales: 5e6, margin: -75 }), loss = { eps: -0.13, sales: 5.9e6, margin: -55 };
  assert.equal(taken(loss, [{ eps: 0.13, year: 4 }], [third]), undefined);
  assert.equal(taken(loss, [{ eps: -0.12, year: 4 }], [third]), -0.12);
  assert.equal(taken({ eps: -0.01 }, [{ eps: 0.01, year: 4 }]), 0.01, "within 3 cents it can't be told");
});

test("one far from ours is taken where the quarter's profit agrees with it, and only there", () => {
  // Listed during the year, with ten times the shares since: the year less its other quarters is a profit, the quarter was a loss.
  const third = period("2025-09-30", -0.4, { sales: 200, margin: -20 }), ours = { eps: 2.87, sales: 200, margin: -14.5 };
  assert.equal(taken(ours, [{ eps: -0.29, year: 4 }], [third]), -0.29);
  assert.equal(taken(ours, [{ eps: 0.29, year: 4 }], [third]), undefined);
  assert.equal(taken({ ...ours, common: 280 }, [{ eps: -0.29, year: 4 }], [third]), undefined, "the profit for common shares counts, where it's another");
  assert.equal(taken(ours, [{ eps: -0.29, year: 4 }], [{ ...third, epsDerived: true }]), undefined, "without a filed figure beside it the number of shares isn't known");
});

test("of several releases the first counts, if it's of our year and not far off", () => {
  assert.equal(taken({ eps: 1 }, [{ eps: 1.02, year: 4 }, { eps: 1.01, year: 4 }]), 1.02);
  assert.equal(taken({ eps: 1 }, [{ eps: 1.02, year: 5 }, { eps: 1.01, year: 4 }]), 1.01);
  assert.equal(taken({ eps: 1 }, [{ eps: 0.45, year: 4 }, { eps: 1.01, year: 4 }]), 1.01);
});

test("the changes that rest on it follow, and it's no longer one that was worked out", () => {
  // Meta: the year less its other quarters gives 7.98, the company said 8.02.
  const quarters = [fourth("2023-12-31", 5.33), fourth("2024-12-31", 7.98), fourth(END, 8.87)];
  const put = withTaken(quarters, new Map([["2024-12-31", 8.02], [END, 8.88]]));
  assert.deepEqual(put.map((q) => [q.eps, q.epsChange && Math.round(q.epsChange * 10) / 10, q.epsDerived, q.epsGiven]), [[5.33, null, true, undefined], [8.02, 50.5, false, true], [8.88, 10.7, false, true]]);
});

test("a rise from a loss stays marked, and loses the mark where it was a profit", () => {
  const change = (before: number) => withTaken([fourth("2024-12-31", -0.01), period(END, 0.5, { epsFromLoss: true, epsChange: 5100 })], new Map([["2024-12-31", before]]))[1]!;
  assert.deepEqual([change(-0.02).epsFromLoss, change(-0.02).epsChange], [true, 2600]);
  assert.deepEqual([change(0.01).epsFromLoss, "epsFromLoss" in change(0.01)], [undefined, false]);
});

test("a figure from before a receipt's split still isn't compared", () => {
  const [, after] = withTaken([fourth("2024-12-31", 1, { beforeSplit: "2025-06-01" }), period(END, 2)], new Map([["2024-12-31", 1.02]]));
  assert.equal(after!.epsChange, null);
});

const quarters = [period("2025-03-31", 1), period("2025-06-30", 1), period("2025-09-30", 1), fourth(END, 0.97), period("2026-03-31", 1.2)];

test("four quarters that end with it are the year as filed, others their sum", () => {
  const put = withTaken(quarters, new Map([[END, 1.03]])), years = [period(END, 3.98)];
  assert.equal(earnedIn(put.slice(0, 4), years), 3.98);
  assert.equal(earnedIn(put.slice(1), years), 4.23);
  assert.equal(earnedIn(quarters.slice(0, 4), years).toFixed(4), "3.9700", "worked out, it's what makes the sum");
  assert.equal(earnedIn(put.slice(0, 4), []), 4.03, "without the year");
  const adjusted = put.slice(0, 4).map((q) => ({ ...q, eps: 2, adjusted: { before: 1, filed: END, eps: q.eps, epsChange: null } }));
  assert.equal(earnedIn(adjusted, years), 8, "adjusted ones add up as they are");
});

test("the sums for the growth over some years go along, and end with the filed year too", () => {
  const put = withTaken(quarters, new Map([[END, 1.03]])), years = [period(END, 3.98)], sums = (end: string, now: number) => ({ end, now, then: 2, years: 3 });
  assert.equal(sumsWith(sums("2026-03-31", 4.17), quarters, put, years)!.now.toFixed(4), "4.2300");
  assert.deepEqual(sumsWith(sums(END, 3.97), quarters.slice(0, 4), put.slice(0, 4), years), sums(END, 3.98));
  assert.equal(sumsWith(null, quarters, put, years), null);
  assert.deepEqual(sumsWith({ end: "2028-12-31", now: 9, then: 3.97, years: 3 }, quarters, put, years), { end: "2028-12-31", now: 9, then: 3.98, years: 3 });
});

test("figures read anew from SEC's data have what is stored", () => {
  const stored = { quarters: withTaken(quarters, new Map([[END, 1.03]])) };
  assert.deepEqual(asStored({ quarters }, stored).quarters, stored.quarters);
  assert.deepEqual(asStored({ quarters: quarters.slice(0, 3) }, stored).quarters, quarters.slice(0, 3));
});
