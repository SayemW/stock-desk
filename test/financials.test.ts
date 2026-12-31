import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts, Fact } from "../src/server/facts.ts";
import type { Split } from "../src/shared/types.ts";
import { annualFigures, financials, joinFacts } from "../src/server/financials.ts";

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
  assert.match(financials({}, []).note!, /no earnings or sales/);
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

test("margins and the return on equity go by the owners' profit", () => {
  const year = (val: number) => [{ start: "2025-01-01", end: "2025-12-31", val, filed: "2026-02-01" }];
  const profit = (tags: Record<string, number>, taxonomy = "us-gaap") => {
    const data = { facts: { [taxonomy]: Object.fromEntries(Object.entries({ Revenues: 1000, ...tags }).map(([tag, val]) => [tag, { units: { USD: year(val) } }])) } } as CompanyFacts;
    return [annualFigures(data, "2025-12-31").netIncome, financials(data, []).years.at(-1)?.margin];
  };
  assert.deepEqual(profit({ NetIncomeLoss: 90, ProfitLoss: 400, NetIncomeLossAttributableToNoncontrollingInterest: 300, NetIncomeLossAvailableToCommonStockholdersBasic: 80 }), [90, 9], "as filed");
  assert.deepEqual(profit({ ProfitLoss: 400, NetIncomeLossAttributableToNoncontrollingInterest: 300, NetIncomeLossAvailableToCommonStockholdersBasic: 80 }), [100, 10], "the whole one less the others' part");
  assert.deepEqual(profit({ ProfitLoss: 400 }), [400, 40]);
  assert.deepEqual(profit({ NetIncomeLossAvailableToCommonStockholdersBasic: 80 }), [80, 8], "only where nothing else is filed");
  assert.equal(profit({ ProfitLoss: 400, ProfitLossAttributableToNoncontrollingInterests: 30 }, "ifrs-full")[0], 370);
});

test("a year's profit by one name and nine months' by another give the last quarter", () => {
  // ICU Medical's own for 2025.
  const list = (end: string, val: number, filed: string) => ({ units: { USD: [f("2025-01-01", end, val, filed)] } });
  const sales = { units: { USD: [f("2025-01-01", "2025-09-30", 1_600_000, "2025-11-06"), f("2025-01-01", "2025-12-31", 2_100_000, "2026-02-26")] } };
  const { quarters } = financials({ facts: { "us-gaap": { Revenues: sales, NetIncomeLoss: list("2025-12-31", 732, "2026-02-26"), ProfitLoss: list("2025-09-30", 16_466, "2025-11-06") } } } as CompanyFacts, []);
  assert.equal(quarters.at(-1)?.margin?.toFixed(3), ((100 * (732 - 16_466)) / 500_000).toFixed(3));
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
  // An average of one of two classes, or profit of another kind than it gave, would go on with other earnings per share.
  assert.deepEqual(financials(data([f("2025-01-01", "2025-03-31", 1.5, "2025-05-01")]), split).quarters.map((q) => q.eps), [0.75]);
  assert.deepEqual(financials(data([f("2025-01-01", "2025-03-31", 0.02, "2025-05-01")]), split).quarters.map((q) => q.eps), [0.01, 4.5], "a few cents say too little");
});

test("a company's figures are read in the currency it reports in", () => {
  const year = new Date().getUTCFullYear() - 1, whole = (y: number, val: number) => f(`${y}-01-01`, `${y}-12-31`, val, `${y + 1}-02-28`);
  const reading = (units: Record<string, Fact[]>) => financials({ facts: { "ifrs-full": { Revenue: { units } } } } as CompanyFacts, []);
  // A few dollars from years ago don't count, nor the latest year's given in dollars as well.
  const euros = reading({ USD: [whole(2017, 28), whole(year, 33)], EUR: [whole(year - 2, 16), whole(year - 1, 20), whole(year, 30)] });
  assert.deepEqual([euros.currency, euros.years.map((y) => y.sales), euros.years.at(-1)!.salesChange], ["EUR", [16, 20, 30], 50]);
  // One that has gone over to dollars, or is only late.
  assert.equal(reading({ CAD: [whole(year - 3, 20)], USD: [whole(year, 30)] }).currency, undefined);
  assert.equal(reading({ USD: [whole(2017, 28)] }).years.length, 1);
});

test("the notes a bank sells in dollars don't make it one that reports in dollars", () => {
  const year = new Date().getUTCFullYear() - 1, whole = f(`${year}-01-01`, `${year}-12-31`, 66, `${year + 1}-02-28`);
  const bank = { "ifrs-full": { Revenue: { units: { CAD: [whole] } } }, ffd: { NrrtvMaxAggtOfferingPric: { units: { USD: [whole, whole, whole] } } } };
  const { currency, years } = financials({ facts: bank } as unknown as CompanyFacts, []);
  assert.deepEqual([currency, years.map((y) => y.sales)], ["CAD", [66]]);
});

test("foreign companies' other names for sales and earnings are read", () => {
  const year = (val: number) => [f("2025-01-01", "2025-12-31", val, "2026-02-28")];
  const last = (lines: Record<string, number>) => {
    const tags = Object.entries(lines).map(([tag, val]) => [tag, { units: { [tag.includes("PerShare") ? "USD/shares" : "USD"]: year(val) } }]);
    const { sales, eps } = financials({ facts: { "ifrs-full": Object.fromEntries(tags) } } as CompanyFacts, []).years.at(-1)!;
    return [sales, eps];
  };
  assert.deepEqual(last({ RevenueFromContractsWithCustomers: 6566, DilutedEarningsLossPerShare: 0.76, BasicEarningsLossPerShare: 0.77 }), [6566, 0.76]);
  assert.deepEqual(last({ RevenueAndOperatingIncome: 49573, BasicEarningsLossPerShare: 2.46 }), [49573, 2.46]);
  assert.deepEqual(last({ Revenue: 1000, RevenueFromContractsWithCustomers: 900, DilutedEarningsLossPerShareFromContinuingOperations: 1.1 }), [1000, 1.1]);
});

test("the accounts of a company that was taken over aren't the buyer's", () => {
  const own = f("2024-01-01", "2024-12-31", 2.5, "2025-02-20"), other = { ...f("2023-10-01", "2024-09-28", 4.38, "2025-04-29"), form: "8-K" };
  assert.deepEqual(financials(facts([own, other]), []).years.map((y) => y.eps), [2.5]);
  assert.deepEqual(financials(facts([other]), []).years.map((y) => y.eps), [4.38]);
});

test("the profit for common shares is kept where it isn't the net income", () => {
  const quarter = (val: number) => [f("2026-04-01", "2026-06-30", val, "2026-08-01")];
  const common = (tags: Record<string, number>) => financials({ facts: { "us-gaap": {
    Revenues: { units: { USD: quarter(1753) } }, ...Object.fromEntries(Object.entries(tags).map(([tag, val]) => [tag, { units: { USD: quarter(val) } }])),
  } } } as CompanyFacts, []).quarters.at(-1)!.common;
  assert.equal(common({ NetIncomeLoss: 1172, NetIncomeLossAvailableToCommonStockholdersBasic: 904 }), 904);
  // Worked out from the parts: the other owners' and the preferred shares'.
  assert.equal(common({ ProfitLoss: 250, NetIncomeLossAttributableToNoncontrollingInterest: -5, PreferredStockDividendsIncomeStatementImpact: 29 }), 226);
  assert.equal(common({ NetIncomeLoss: 422 }), undefined);
});

test("no earnings per share come from the count of one small share class", () => {
  const year = (val: number) => [f("2025-01-01", "2025-12-31", val, "2026-02-20")];
  const eps = (shares: number, splits: Split[] = []) => financials({ facts: {
    "us-gaap": { Revenues: { units: { USD: year(4180) } }, NetIncomeLoss: { units: { USD: year(96) } }, WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: year(shares) } } },
    dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-02-19", val: 80, filed: "2026-02-20" }, { end: "2031-02-19", val: 900, filed: "2031-02-20" }] } } },
  } } as CompanyFacts, splits).years.at(-1)!.eps;
  assert.deepEqual([eps(1.3), eps(64)], [null, 1.5]);
  // Shares joined or split since the report count alike on both sides.
  const since = (ratio: number) => [{ date: "2026-03-10", ratio }];
  assert.deepEqual([eps(64, since(0.1)), eps(1.3, since(10))], [15, null]);
});
