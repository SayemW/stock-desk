import assert from "node:assert/strict";
import { test } from "node:test";
import { isCompanyShare, isOtherShare, type Listed } from "../src/shared/company-shares.ts";
import { changesOver, placeSums, ratingReport, strengthRatings } from "../src/shared/strength.ts";

const calendar = Array.from({ length: 505 }, (_, i) => new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10));
const benchmark = calendar.map((time) => ({ time }));
const last = calendar.length - 1;
/** Bars on every day from `from` on. */
const stock = (close: (i: number) => number, from = 0, volume = 1e6) =>
  calendar.slice(from).map((time, i) => ({ time, close: close(i + from), volume }));
/** A hundred stocks, each a little stronger than the one before. */
const field = Array.from({ length: 100 }, (_, n) => [`S${n}`, stock((i) => 100 * (1 + n / 1e5) ** i)] as const);
const names: Listed = { companies: new Set([...field.map(([symbol]) => symbol), "X"]), blankChecks: new Set(), outstanding: new Map() };
const rate = (...more: [string, ReturnType<typeof stock>][]) => ratingReport([...field, ...more], benchmark, names)!;

test("each period's change becomes a place first, and the weighted places are added up", () => {
  const rows = [[1, 9], [2, 5], [3, 1]].map((changes, i) => ({ key: "ABC"[i]!, changes, ranked: true, placed: true }));
  assert.deepEqual([...placeSums(rows, [[1, 2], [5, 1]]).values()], [0 * 2 + 2, 1 * 2 + 1, 2 * 2 + 0]);
  // How much larger a change is doesn't matter, only how many are smaller.
  const huge = rows.with(2, { key: "C", changes: [3e9, 1], ranked: true, placed: true });
  assert.deepEqual(placeSums(huge, [[1, 2], [5, 1]]), placeSums(rows, [[1, 2], [5, 1]]));
});

test("the rating is the share of ranked ones below, from 1 to 99, and ties share the lower one", () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({ key: String(i), changes: [i], ranked: true, placed: true }));
  const ratings = strengthRatings(rows, [[1, 1]]);
  assert.deepEqual([0, 2, 3, 100, 199].map((i) => ratings.get(String(i))), [1, 1, 2, 50, 99]);
  assert.deepEqual([...strengthRatings([1, 1, 2].map((x, i) => ({ key: String(i), changes: [x], ranked: true, placed: true })), [[1, 1]]).values()], [1, 1, 67]);
  assert.equal(strengthRatings(rows.slice(0, 1), [[1, 1]]).size, 0);
});

test("one that isn't ranked gets a rating and moves no other's", () => {
  const without = rate();
  const worth = (value: number) => ({ ...names, outstanding: new Map([["X", value / (50 + last - 84)]]) }), rising = stock((i) => 50 + i);
  const few = ratingReport([...field, ["X", rising] as const], benchmark, worth(34.9e6))!, thin = rate(["X", stock((i) => 50 + i, 0, 1)]);
  for (const report of [few, thin]) {
    assert.equal(report.ranked, 100);
    assert.ok(report.ratings.X!.months12! >= 1);
    assert.deepEqual(report.ratings.S50, without.ratings.S50);
  }
  assert.equal(ratingReport([...field, ["X", rising] as const], benchmark, worth(35.1e6))!.ranked, 101);
  const fund = ratingReport([...field, ["FUND", rising]], benchmark, names)!;
  assert.deepEqual([fund.ranked, fund.ratings.FUND!.months12], [100, 99]);
  assert.equal(ratingReport([...field, ["X", rising] as const], benchmark, { ...names, blankChecks: new Set(["X"]) })!.ranked, 100);
});

test("without its older days a stock has no rating and moves no other's, but a young one has", () => {
  const since = last - 100, fallen = stock((i) => 200 - i / 4, since), without = rate(), begun = (day: string) => ({ ...names, begun: new Map([["X", day]]) });
  const report = (day: string, bars = fallen) => ratingReport([...field, ["X", bars] as const], benchmark, begun(day))!;
  const cut = report("2020-01-02");
  assert.deepEqual([cut.ratings.X, cut.ranked, cut.prior[0]!.ranks.X], [{ months3: null, months6: null, months12: null }, 100, undefined]);
  assert.deepEqual(cut.ratings.S50, without.ratings.S50);
  assert.ok(report(calendar[since - 3]!).ratings.X!.months12, "nobody traded on its first days");
  const kept = report("2020-01-02", stock((i) => 200 - i / 4, last - 300));
  assert.ok(kept.ratings.X!.months12, "a year is there");
  assert.deepEqual(kept.prior.map((p) => p.ranks.X !== undefined), [true, true, false, false]);
});

test("a short history without a first day of trading has no rating, as it may be an old stock's under a new symbol", () => {
  const without = rate();
  const report = (since: number, begun: Map<string, string>) => ratingReport([...field, ["X", stock((i) => 50 + i, since)] as const], benchmark, { ...names, begun })!;
  for (const since of [last, last - 9, last - 200]) {
    // As stored after an answer that named none, and as noted once it was asked for by itself.
    for (const begun of [new Map<string, string>(), new Map([["X", ""]])]) {
      const { ratings, ranked } = report(since, begun);
      assert.deepEqual([ratings.X, ranked], [{ months3: null, months6: null, months12: null }, 100]);
      assert.deepEqual(ratings.S50, without.ratings.S50);
    }
  }
  assert.ok(report(last - 9, new Map([["X", calendar[last - 9]!]])).ratings.X!.months12, "it's new, and the source says since when");
  assert.ok(report(last - 300, new Map()).ratings.X!.months12, "a year is there");
});

test("a company that has crashed since stays among the ranked ones", () => {
  const crashed = stock((i) => (i > last - 50 ? 0.5 : 100));
  const listed = { ...names, outstanding: new Map([["X", 40e6 / 100]]) };
  assert.equal(ratingReport([...field, ["X", crashed] as const], benchmark, listed)!.ranked, 101);
});

test("a stock under a year old is ranked, and its changes move nobody else's places", () => {
  // The strongest of all: the others are one place of 101 lower, but their sums are the same.
  const young = rate(["X", stock((i) => 2 ** i, last - 250)]), old = rate(["X", stock((i) => 2 ** i, last - 251)]);
  assert.deepEqual([young.ranked, old.ranked], [101, 101]);
  assert.deepEqual(changesOver({ close: Float64Array.from([1, 2, 3]), first: 0 }, 2, [[1, 1], [2, 1]]), [1.5, 3]);
});

test("in a young stock's life the first longer period counts from its first close, and every one after as no change", () => {
  // Three closes: 10, 15, 30.
  const close = Float64Array.from([0, 0, 10, 15, 30]);
  assert.deepEqual(changesOver({ close, first: 2 }, 4, [[1, 1], [2, 1], [3, 1], [5, 1]]), [2, 3, 3, 1]);
  assert.deepEqual(changesOver({ close, first: 2 }, 4, [[1, 1], [3, 1], [4, 1]]), [2, 3, 1]);
  // Listed 102 sessions ago and doubled on its second day: only the 130 days see that. All others have risen,
  // so without a change, over 195 and 251 days, it is the weakest.
  const report = rate(["X", stock((i) => (i === last - 102 ? 10 : 20), last - 102)]);
  assert.deepEqual([report.ratings.X!.months3, report.ratings.X!.months12], [1, 20]);
});

test("the 12 months go back 251 sessions", () => {
  // Twice as high from 251 sessions ago on, and flat since.
  const from = (day: number) => rate(["X", stock((i) => (i < day ? 10 : 20))]).ratings.X!.months12;
  assert.ok(from(last - 250)! > from(last - 251)!);
  assert.equal(from(last - 251), from(last - 252));
});

test("a missed day carries the last close, and later or worthless prices are ignored", () => {
  const whole = stock((i) => 100 + i);
  const gap = whole.filter((_, i) => i !== last - 65 && i !== last);
  const carried = stock((i) => 100 + (i === last - 65 || i === last ? i - 1 : i));
  assert.deepEqual(rate(["X", gap]).ratings.X, rate(["X", carried]).ratings.X);
  const odd = [...whole, { time: "2030-01-01", close: 1, volume: 1e6 }];
  assert.deepEqual(rate(["X", odd]).ratings.X, rate(["X", whole]).ratings.X);
  assert.equal(rate(["X", whole.map((b) => ({ ...b, close: 0 }))]).ratings.X, undefined);
});

test("earlier ratings are what the same steps gave on that day", () => {
  const turning = stock((i) => (i < 400 ? 100 + i : 900 - i));
  const report = rate(["X", turning]);
  report.prior.forEach(({ date, ranks }, i) => {
    const back = [5, 20, 126, 252][i]!;
    assert.equal(date, calendar[last - back]);
    const then = ratingReport([...field, ["X", turning] as const].map(([s, bars]) => [s, bars.slice(0, -back)] as const), benchmark.slice(0, -back), names)!;
    for (const [symbol, rating] of Object.entries(then.ratings)) assert.equal(ranks[symbol], rating.months12);
  });
  assert.equal(ratingReport(field, [], names), null);
});

test("companies' shares are told from funds, notes and blank-check companies", () => {
  const is = (name: string, sic?: string, symbol = "X") => isCompanyShare({ symbol, name }, sic);
  assert.ok(is("Apple Inc.", "3571"));
  assert.ok(is("Northern Trust Corporation", "6022"));
  for (const foreign of ["ASML Holding N.V.", "Toyota Motor Corporation", "Sabine Royalty Trust", "Preferred Bank"]) assert.ok(is(foreign), foreign);
  for (const [name, sic] of [["Ares Capital Corporation", ""], ["Gores Holdings X, Inc.", "6770"], ["Eureka Acquisition Corp", "4400"]]) assert.ok(!is(name!, sic), name);
  for (const other of ["Mexico Fund, Inc. (The)", "Nuveen Core Equity Alpha", "iPath Select MLP ETN", "Entergy New Orleans, LLC First Mortgage Bonds"]) assert.ok(!is(other), other);
  assert.ok(!is("Tri Continental Corporation", undefined, "TY"));
});

test("a warrant or preferred share is told by the letter after its stock's symbol", () => {
  const listed = new Set(["PSNY", "PSNYW", "WAFD", "WAFDP", "GOOG", "GOOGL", "ABCDW"]);
  assert.deepEqual([...listed].filter((symbol) => isOtherShare(symbol, listed)), ["PSNYW", "WAFDP"]);
});

test("blank-check, tiny and halted companies show no rating, and no other rating changes", () => {
  const half = stock((i) => 100 * 1.0005 ** i);
  const halted = half.map((b, i) => (i > last - 21 ? { ...b, volume: 0 } : b));
  const price = half.at(-1)!.close;
  const none = { months3: null, months6: null, months12: null };
  const all = rate(["X", half]);
  assert.ok(all.ratings.X!.months12);
  const cases: [Listed, typeof half, typeof all][] = [
    [{ ...names, blankChecks: new Set(["X"]) }, half, rate()],
    [{ ...names, outstanding: new Map([["X", 15.9e6 / price]]) }, half, rate()],
    // It is among the ranked ones still, as others are placed against it.
    [names, halted, all],
  ];
  for (const [listed, bars, others] of cases) {
    const report = ratingReport([...field, ["X", bars] as const], benchmark, listed)!;
    assert.deepEqual(report.ratings, { ...others.ratings, X: none });
    assert.equal(report.ranked, others.ranked);
    assert.deepEqual(report.prior.map((p) => p.ranks.X), [undefined, undefined, undefined, undefined]);
  }
  const small = ratingReport([...field, ["X", half] as const], benchmark, { ...names, outstanding: new Map([["X", 16.1e6 / price]]) })!;
  assert.ok(small.ratings.X!.months12);
  // One trade in those 21 days is enough.
  const thin = halted.with(last - 20, { ...halted[last - 20]!, volume: 1 });
  assert.ok(rate(["X", thin]).ratings.X!.months12);
});
