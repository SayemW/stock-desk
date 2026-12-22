import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { financials, joinFacts } from "../src/server/financials.ts";

const f = (start: string, end: string, val: number, filed: string) => ({ start, end, val, filed });
const facts = (eps: object[], sales: object[] = []) =>
  ({ facts: { "us-gaap": {
    EarningsPerShareDiluted: { units: { "USD/shares": eps } },
    Revenues: { units: { USD: sales } },
  } } }) as CompanyFacts;

// A fiscal year ending in June: three reported quarters, running totals, and the year.
const year = (y: number, q: [number, number, number, number], filed: string) => [
  f(`${y - 1}-07-01`, `${y - 1}-09-30`, q[0], filed),
  f(`${y - 1}-10-01`, `${y - 1}-12-31`, q[1], filed),
  f(`${y}-01-01`, `${y}-03-31`, q[2], filed),
  f(`${y - 1}-07-01`, `${y}-03-31`, q[0] + q[1] + q[2], filed),
  f(`${y - 1}-07-01`, `${y}-06-30`, q[0] + q[1] + q[2] + q[3], filed),
];

test("the fourth quarter is the year less nine months, and changes are on a year before", () => {
  const data = year(2025, [10, 10, 10, 10], "2025-08-01").concat(year(2026, [20, 5, 10, 15], "2026-08-01"));
  const result = financials(facts([], data), []);
  const last = result.quarters.at(-1)!;
  assert.deepEqual([last.start, last.end, last.sales, last.salesDerived, last.salesChange], ["2026-04-01", "2026-06-30", 15, true, 50]);
  assert.equal(result.quarters.length, 8);
  assert.deepEqual(result.years.map((y) => y.sales), [40, 50]);
});

test("earnings filed before a split are put on today's shares", () => {
  const data = [f("2025-01-01", "2025-03-31", 4, "2025-05-01"), f("2026-01-01", "2026-03-31", 1.5, "2026-05-01")];
  const q = financials(facts(data), [{ date: "2025-09-01", ratio: 4 }]).quarters;
  assert.deepEqual(q.map((p) => p.eps), [1, 1.5]);
  assert.equal(q[1]!.epsChange, 50);
});

test("a restated figure replaces the first one", () => {
  const data = [f("2025-01-01", "2025-03-31", 2, "2025-05-01"), f("2025-01-01", "2025-03-31", 1, "2026-05-01")];
  assert.equal(financials(facts(data), []).quarters[0]!.eps, 1);
});

test("a change from a loss is in percent of the loss and marked, and from zero there is none", () => {
  const changeOf = (before: number, now: number) => {
    const { epsChange, epsFromLoss } = financials(facts([f("2025-01-01", "2025-03-31", before, "2025-05-01"), f("2026-01-01", "2026-03-31", now, "2026-05-01")]), []).quarters[1]!;
    return [epsChange && Math.round(epsChange * 100) / 100, epsFromLoss ?? false];
  };
  assert.deepEqual([changeOf(-0.2, -0.35), changeOf(-0.28, 0.07), changeOf(-1, -0.5)], [[-75, true], [125, true], [50, true]]);
  assert.deepEqual([changeOf(0.2, -0.1), changeOf(0, 1)], [[-150, false], [null, false]]);
});

test("announcement days go to the quarter before them", () => {
  const data = [f("2026-01-01", "2026-03-31", 1, "2026-05-01")];
  assert.equal(financials(facts(data), [], ["2026-01-30", "2026-04-28"]).quarters[0]!.announced, "2026-04-28");
});

test("an announcement within days of the quarter's end isn't the results where another came before the report", () => {
  const day = (announcements: string[], filed?: string) => {
    const reports = filed ? [{ form: "10-Q", accn: "a", end: "2026-03-31", filed }] : [];
    return financials(facts([{ ...f("2026-01-01", "2026-03-31", 1, "2026-05-08"), accn: "a" }]), [], announcements, reports).quarters[0]!.announced;
  };
  assert.equal(day(["2026-04-03", "2026-04-29", "2026-05-20"], "2026-05-08"), "2026-04-29");
  // A report of the last few days isn't among `reports` yet.
  assert.equal(day(["2026-04-03", "2026-04-29"]), "2026-04-29");
  // One that is this quick, and its next quarter's.
  assert.equal(day(["2026-04-08", "2026-07-09"], "2026-04-08"), "2026-04-08");
  assert.equal(day(["2026-04-08", "2026-07-09"]), "2026-04-08");
  // A later one, such as a correction, changes nothing for an ordinary first one.
  assert.equal(day(["2026-04-14", "2026-05-01"], "2026-05-08"), "2026-04-14");
});

test("a company with nothing filed says so", () => {
  assert.match(financials({}, []).note!, /no US-dollar/);
});

test("a new holding company's figures join the old company's only if they agree", () => {
  const older = facts([], year(2025, [10, 11, 12, 13], "2025-08-01"));
  const newer = facts([], [f("2025-07-01", "2025-09-30", 20, "2026-10-30"), ...year(2025, [10, 11, 12, 13], "2026-10-30")]);
  const joined = joinFacts(older, newer, "2026-07-01")!;
  assert.equal(financials(joined, []).quarters.length, 5);
  assert.deepEqual(financials(joined, []).years.map((y) => y.sales), [46]);
  assert.equal(joinFacts(older, facts([], year(2025, [1, 2, 3, 4], "2026-10-30")), "2026-07-01"), null);
});

test("a report that SEC's data lacks leaves a row that says so, not a silent gap", () => {
  const data = facts([], [
    { ...f("2026-01-01", "2026-03-31", 1, "2026-05-01"), accn: "a" },
    { ...f("2026-07-01", "2026-09-30", 2, "2026-11-01"), accn: "c" },
  ]);
  const report = (accn: string, end: string) => ({ form: "10-Q", accn, end, filed: end });
  const result = financials(data, [], [], [report("a", "2026-03-31"), report("b", "2026-06-30"), report("c", "2026-09-30")]);
  assert.deepEqual(result.quarters.map((q) => [q.end, q.sales]), [["2026-03-31", 1], ["2026-06-30", null], ["2026-09-30", 2]]);
  assert.deepEqual(result.missing!.map((m) => m.end), ["2026-06-30"]);
});

test("zeros, or one period under two names, don't show that two companies are one", () => {
  const q = (y: number, val: number) => f(`${y}-01-01`, `${y}-03-31`, val, `${y}-05-01`);
  const data = (first: number, shared: number) => ({ facts: { "us-gaap": {
    EarningsPerShareDiluted: { units: { "USD/shares": [q(first, 9), q(2025, shared)] } },
    EarningsPerShareBasic: { units: { "USD/shares": [q(2025, shared)] } },
  } } }) as CompanyFacts;
  assert.equal(joinFacts(data(2024, 0), data(2026, 0), "2026-07-01"), null);
  assert.equal(joinFacts(data(2024, 5), data(2026, 5), "2026-07-01"), null);
});

test("what the old company reports after the change stays its own", () => {
  const shared = [f("2023-01-01", "2023-03-31", 1, "2023-05-01"), f("2024-01-01", "2024-03-31", 2, "2024-05-01")];
  const older = facts([], [...shared, f("2026-01-01", "2026-03-31", 777, "2026-05-01")]);
  const newer = facts([], [...shared, f("2025-01-01", "2025-03-31", 456, "2025-05-01")]);
  const joined = joinFacts(older, newer, "2025-07-01")!;
  assert.deepEqual(financials(joined, []).quarters.map((q) => q.sales), [1, 2, 456]);
});

test("each quarter carries its after-tax margin", () => {
  const fact = (val: number) => ({ start: "2026-01-01", end: "2026-03-31", val, filed: "2026-05-01" });
  const { quarters } = financials({ facts: { "us-gaap": {
    Revenues: { units: { USD: [fact(200)] } },
    NetIncomeLoss: { units: { USD: [fact(50)] } },
  } } }, []);
  assert.equal(quarters[0]!.margin, 25);
});

test("continuing operations' earnings fill in only where they are the whole company's", () => {
  const fact = (start: string, end: string, val: number) => f(start, end, val, "2026-11-01");
  const quarters = (year: number, continuingYear: number) => financials({ facts: { "us-gaap": {
    EarningsPerShareDiluted: { units: { "USD/shares": [fact("2025-01-01", "2025-12-31", year)] } },
    IncomeLossFromContinuingOperationsPerDilutedShare: { units: { "USD/shares": [
      fact("2023-01-01", "2023-03-31", 2), fact("2025-01-01", "2025-09-30", 7), fact("2025-01-01", "2025-12-31", continuingYear),
    ] } },
  } } }, []).quarters.map((q) => [q.end, q.eps, q.epsDerived]);
  assert.deepEqual(quarters(10, 10), [["2023-03-31", 2, false], ["2025-12-31", 3, true]]);
  // A business was discontinued in 2025: a year with it less nine months without it is no quarter.
  assert.deepEqual(quarters(10, 11), [["2023-03-31", 2, false]]);
});

test("without earnings per share they are worked out from profit for common shares and the average count", () => {
  const profit = [f("2025-01-01", "2025-03-31", 300, "2025-05-01"), f("2026-01-01", "2026-03-31", 1000, "2026-05-01")];
  const common = [f("2026-01-01", "2026-03-31", 900, "2026-05-01")];
  const shares = [f("2025-01-01", "2025-03-31", 100, "2025-05-01"), f("2026-01-01", "2026-03-31", 200, "2026-05-01")];
  const data = (eps: object[]) => ({ facts: { "us-gaap": {
    EarningsPerShareDiluted: { units: { "USD/shares": eps } },
    NetIncomeLoss: { units: { USD: profit } },
    NetIncomeLossAvailableToCommonStockholdersDiluted: { units: { USD: common } },
    WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares } },
  } } }) as CompanyFacts;
  const split = [{ date: "2025-09-01", ratio: 2 }];
  assert.deepEqual(financials(data([]), split).quarters.map((q) => q.eps), [1.5, 4.5]);
  // Only after the last figure that the company gave itself.
  assert.deepEqual(financials(data([f("2025-01-01", "2025-03-31", 2.9, "2025-05-01")]), split).quarters.map((q) => q.eps), [1.45, 4.5]);
  assert.deepEqual(financials(data([f("2026-01-01", "2026-03-31", 4.4, "2026-05-01")]), split).quarters.map((q) => q.eps), [4.4]);
});

test("a company that reports in another currency says so, and its old figures in dollars aren't shown", () => {
  const recent = `${new Date().getUTCFullYear() - 1}-12-31`;
  const inEuros = (unit: string, ...dollars: object[]) => ({ facts: { "ifrs-full": {
    Revenue: { units: { USD: dollars } }, Assets: { units: { [unit]: [{ end: recent, val: 5, filed: recent }] } },
  } } }) as CompanyFacts;
  const old = f("2017-01-01", "2017-12-31", 28, "2018-02-28");
  const { years, quarters, note } = financials(inEuros("EUR", old), []);
  assert.deepEqual([years, quarters], [[], []]);
  assert.match(note!, /another currency \(EUR\)/);
  assert.match(financials(inEuros("CAD"), []).note!, /\(CAD\)/);
  // One that is only late, or gives its recent figures in dollars as well.
  assert.equal(financials(inEuros("USD", old), []).years.length, 1);
  assert.equal(financials(inEuros("EUR", f(`${recent.slice(0, 4)}-01-01`, recent, 28, recent)), []).note, null);
});
