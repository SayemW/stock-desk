import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { withDerivedQuarters } from "../src/server/fact-values.ts";
import { salesOf } from "../src/server/sales.ts";

const QUARTERS = [["2026-01-01", "2026-03-31"], ["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"]] as const;

/** Each line's value per quarter; null where a quarter lacks it. */
const facts = (lines: Record<string, (number | null)[]>) =>
  ({ facts: { "us-gaap": Object.fromEntries(Object.entries(lines).map(([tag, values]) => [tag, { units: { USD: values.flatMap((val, i) =>
    val === null ? [] : [{ start: QUARTERS[i]![0], end: QUARTERS[i]![1], val, filed: "2026-11-01" }]) } }])) } }) as unknown as CompanyFacts;
const sales = (lines: Record<string, (number | null)[]>) =>
  salesOf(facts(lines), "USD").sort((a, b) => a.end.localeCompare(b.end)).map((v) => v.val);

const FEES = "RevenueFromContractWithCustomerExcludingAssessedTax";

test("a bank's sales are its net interest and other income, not its fees", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [800, 810, 820], NoninterestIncome: [200, 190, -20], [FEES]: [50, 51, 52] }), [1000, 1000, 800]);
});

test("net interest income is read under its newer name too", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [80, null, null], InterestRevenueExpenseNet: [null, 81, 82], NoninterestIncome: [20, 20, 20] }), [100, 101, 102]);
});

test("a bank's own total goes before the sum, and an older period comes only from a line that is the same", () => {
  const bank = { InterestIncomeExpenseNet: [null, 80, 90], NoninterestIncome: [null, 20, 20] };
  assert.deepEqual(sales({ ...bank, RevenuesNetOfInterestExpense: [null, null, 111] }), [100, 111]);
  assert.deepEqual(sales({ ...bank, RevenuesNetOfInterestExpense: [null, 130, 111] }), [100, 110], "a total that differs isn't mixed in");
  assert.deepEqual(sales({ ...bank, Revenues: [95, 100, 110] }), [95, 100, 110]);
  assert.deepEqual(sales({ ...bank, Revenues: [140, 150, 160] }), [100, 110]);
});

test("a company with a small finance arm keeps its usual line", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [60, 61, 62], NoninterestIncome: [10, 10, 10], Revenues: [10000, 10100, 10200] }), [10000, 10100, 10200]);
});

test("one figure far too large, and none since, doesn't take a bank's sales away", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [14, 15, 16], NoninterestIncome: [4, 4, 4], Revenues: [1235, null, null] }), [18, 19, 20]);
});

test("a company that reported like a bank only long ago keeps its usual line", () => {
  assert.deepEqual(sales({ InterestIncomeExpenseNet: [5, null, null], NoninterestIncome: [1, null, null], Revenues: [30, 31, 32] }), [30, 31, 32]);
});

test("a line of a small part of the company gives way to the whole", () => {
  assert.deepEqual(sales({ Revenues: [1, 1, 2], [FEES]: [100, 110, 120] }), [100, 110, 120]);
  assert.deepEqual(sales({ OperatingLeaseLeaseIncome: [390, 391, 392], [FEES]: [3, 4, 5] }), [390, 391, 392]);
});

test("one quarter with a large loss on hedges is still the total", () => {
  assert.deepEqual(sales({ Revenues: [100, 20, 110], [FEES]: [105, 100, 105] }), [100, 20, 110]);
});

test("a single slip in another line, or rent on the side, doesn't cut off a company's sales", () => {
  const usual = [950, 960, 970];
  assert.deepEqual(sales({ [FEES]: usual, RevenueFromContractWithCustomerIncludingAssessedTax: [107000, null, null] }), usual);
  assert.deepEqual(sales({ [FEES]: usual, RevenueFromContractWithCustomerIncludingAssessedTax: [null, null, 107000] }), usual, "nor one in the newest quarter");
  // The slip itself still stands where its line goes first.
  assert.deepEqual(sales({ [FEES]: usual, Revenues: [107000, null, null] }).slice(1), [960, 970]);
  assert.deepEqual(sales({ [FEES]: [0.1, 4, 0.1], OperatingLeaseLeaseIncome: [0.8, 0.8, 0.8], OperatingExpenses: [46, 51, 55] }), [0.1, 4, 0.1]);
});

test("utilities and lending funds have a line of their own", () => {
  assert.deepEqual(sales({ RegulatedOperatingRevenue: [7, 8, 9] }), [7, 8, 9]);
  assert.deepEqual(sales({ GrossInvestmentIncomeOperating: [4, 5, 6] }), [4, 5, 6]);
});

test("rent on the side isn't a company's sales, a landlord's is", () => {
  assert.deepEqual(sales({ OperatingLeaseLeaseIncome: [50, 52, 54], CostsAndExpenses: [1500, 1500, 1500] }), []);
  assert.deepEqual(sales({ OperatingLeaseLeaseIncome: [26, 26, 26], InterestExpenseOperating: [210, 212, 216] }), []);
  assert.deepEqual(sales({ OperatingLeaseLeaseIncome: [490, 495, 498], CostsAndExpenses: [380, 390, 1200] }), [490, 495, 498]);
});

test("a landlord's rent isn't mixed with the total, and goes on where that has ended", () => {
  assert.deepEqual(sales({ Revenues: [140, null, 160], OperatingLeaseLeaseIncome: [130, 135, 150] }), [140, 160]);
  assert.deepEqual(sales({ Revenues: [140, 145, null], OperatingLeaseLeaseIncome: [null, 135, 150] }), [140, 135, 150]);
});

test("a company that no longer reports like a bank isn't read as one", () => {
  const data = facts({ InterestIncomeExpenseNet: [5, null, null], NoninterestIncome: [1, null, null] });
  data.facts!["us-gaap"]!.NetIncomeLoss = { units: { USD: [{ start: "2028-01-01", end: "2028-03-31", val: 1, filed: "2028-05-01" }] } } as never;
  assert.deepEqual(salesOf(data, "USD"), []);
});

test("a company without any sales has none", () => {
  assert.deepEqual(sales({ NoninterestIncome: [1, 2, 3], ProfitLoss: [1, 2, 3] }), []);
});

/** Sales by their first and last day, as filed under the usual line; where a period is given twice, both were filed. */
const filedSales = (...list: [start: string, end: string, val: number, filed?: string][]) =>
  salesOf({ facts: { "us-gaap": { Revenues: { units: { USD: list.map(([start, end, val, filed = "2026-02-20"]) => ({ start, end, val, filed })) } } } } } as unknown as CompanyFacts, "USD")
    .sort((a, b) => a.end.localeCompare(b.end) || b.start.localeCompare(a.start)).map((v) => v.val);
const FIRST = ["2025-01-01", "2025-03-31"] as const, HALF = ["2025-01-01", "2025-06-30"] as const, NINE = ["2025-01-01", "2025-09-30"] as const, YEAR = ["2025-01-01", "2025-12-31"] as const;

test("a year with less sales than three of its quarters takes the other value filed for it, or none", () => {
  const parts = [[...FIRST, 1831], [...HALF, 4004], [...NINE, 6455]] as [string, string, number][];
  assert.deepEqual(filedSales(...parts, [...YEAR, 9102], [...YEAR, 1831]), [1831, 4004, 6455, 9102]);
  assert.deepEqual(filedSales(...parts, [...YEAR, 1831]), [1831, 4004, 6455]);
  assert.deepEqual(filedSales(...parts, [...YEAR, 6500]), [1831, 4004, 6455, 6500], "a weak fourth quarter is none");
  assert.deepEqual(filedSales(...parts, [...YEAR, 9102], [...YEAR, 1831, "2027-02-20"]), [1831, 4004, 6455, 9102], "one of its quarters again is no year filed anew");
  assert.deepEqual(filedSales(...parts, [...YEAR, 9102, "2027-02-20"], [...YEAR, 1831]), [1831, 4004, 6455, 9102], "put right a year later");
  assert.deepEqual(filedSales([...FIRST, 1831], [...HALF, 4004], [...YEAR, 1831]), [1831, 4004, 1831], "two quarters don't tell");
  assert.deepEqual(filedSales([...FIRST, 100], [...HALF, 80], [...NINE, 200], [...YEAR, 120]), [100, 80, 200, 120], "with a negative quarter anything can be");
});

test("quarters filed in thousands beside a year in dollars are left out, small ones of a company that grew stay", () => {
  const parts = [[...FIRST, 0.98], [...HALF, 2], [...NINE, 3.02], ["2026-01-01", "2026-03-31", 1.1]] as [string, string, number][];
  assert.deepEqual(filedSales(...parts, [...YEAR, 4033]), [4033]);
  assert.deepEqual(filedSales(...parts, [...YEAR, 900]), [0.98, 2, 3.02, 900, 1.1]);
});

test("a year filed anew without a business that was split off stays, and gives no fourth quarter", () => {
  const lines = { facts: { "us-gaap": { Revenues: { units: { USD: [[...FIRST, 4469, "2025-05-01"], [...HALF, 9059, "2025-08-01"], [...NINE, 13392, "2025-11-01"], [...YEAR, 18045, "2026-02-19"], [...YEAR, 11465, "2027-02-27"]]
    .map(([start, end, val, filed]) => ({ start, end, val, filed })) } } } } } as unknown as CompanyFacts;
  const values = salesOf(lines, "USD");
  assert.equal(values.find((v) => v.end === YEAR[1])!.val, 11465);
  assert.deepEqual(withDerivedQuarters(values).map((v) => v.val), [4469, 4590, 4333]);
});

/** What was filed for some lines, each figure as [first day, last day, value, form, day of filing]. */
const reports = (lines: Record<string, [string, string, number, string, string][]>) =>
  ({ facts: { "us-gaap": Object.fromEntries(Object.entries(lines).map(([tag, list]) => [tag, { units: { USD: list.map(([start, end, val, form, filed]) => ({ start, end, val, form, filed })) } }])) } }) as unknown as CompanyFacts;

test("a first quarter that the next year's report gives with the dates of the whole year isn't the year", () => {
  const lines = (year: number, quarter: number): [string, string, number, string, string][] => [[...YEAR, quarter, "10-Q", "2026-04-23"], [...YEAR, year, "10-K", "2026-02-19"]];
  assert.deepEqual(salesOf(reports({ Revenues: lines(9_101_641_000, 1_831_286_000) }), "USD").map((v) => v.val), [9_101_641_000]);
  // A lender's too, and either way round.
  assert.deepEqual(salesOf(reports({ InterestIncomeExpenseNet: lines(91_901_000, 20_952_000), NoninterestIncome: lines(40_280_000, 9_044_000).reverse() }), "USD").map((v) => v.val), [132_181_000]);
});

test("quarters in thousands are read from the line that has them in full", () => {
  const quarter = ["2025-09-28", "2026-01-03"] as const, year = ["2025-09-28", "2026-10-03"] as const;
  const data = reports({
    [FEES]: [[...quarter, 1_069_852, "10-Q", "2026-02-05"], [...year, 4_964_957_000, "10-K", "2026-11-19"]],
    RevenueFromContractWithCustomerIncludingAssessedTax: [[...quarter, 1_069_852_000, "10-Q", "2026-02-05"], [...year, 4_964_957_000, "10-K", "2026-11-19"]],
  });
  assert.deepEqual(salesOf(data, "USD").map((v) => v.val), [1_069_852_000, 4_964_957_000]);
});

test("a figure filed a thousand times too large gives way to the same one in full, by the company's costs", () => {
  const half = ["2026-01-01", "2026-06-30"] as const, of = (year: number, val: number): [string, string, number, string, string][] => [[...YEAR, year, "10-K", "2026-03-19"], [...half, val, "10-Q", "2026-08-04"]], read = (data: CompanyFacts) => salesOf(data, "USD").sort((a, b) => a.end.localeCompare(b.end)).map((v) => v.val);
  const lines = { Revenues: of(103_536_000, 50_603_000), [FEES]: of(103_536_000_000, 50_603_000), CostOfRevenue: of(59_185_000, 29_813_000) };
  assert.deepEqual(read(reports(lines)), [103_536_000, 50_603_000]);
  // The other way round, the right one is the larger.
  const larger = { Revenues: of(103_536, 50_603_000), [FEES]: of(103_536_000, 50_603_000), CostOfRevenue: of(59_185_000, 29_813_000) };
  assert.deepEqual(read(reports(larger)), [103_536_000, 50_603_000]);
});

test("fees beside a finance company's own total aren't its sales", () => {
  assert.deepEqual(sales({ [FEES]: [5, 5, 6], RevenuesNetOfInterestExpense: [430, 440, 630] }), [430, 440, 630]);
});

test("a line that is small twice gives way where the other is as large in more periods", () => {
  assert.deepEqual(sales({ Revenues: [1.7, 1.2, null], RevenueFromContractWithCustomerIncludingAssessedTax: [76, 84, 74] }), [76, 84, 74]);
  assert.deepEqual(sales({ [FEES]: [950, 960, 970], RevenueFromContractWithCustomerIncludingAssessedTax: [null, 107000, 107000] }), [950, 960, 970], "the same slip twice says nothing");
});

test("a zero goes where another line has sales, and stays where none has", () => {
  assert.deepEqual(sales({ Revenues: [0, null, null], [FEES]: [50, 60, 70] }), [50, 60, 70]);
  assert.deepEqual(sales({ Revenues: [0, 0, 0] }), [0, 0, 0]);
});

test("a year with less than its first three quarters stands where the reports of two years give it", () => {
  const quarters: [string, string, number, string][] = [[...FIRST, 350, "2025-05-01"], [...HALF, 687, "2025-08-01"], [...NINE, 994, "2025-11-01"]];
  assert.deepEqual(filedSales(...quarters, [...YEAR, 872, "2026-02-20"], [...YEAR, 872, "2027-02-20"]), [350, 687, 994, 872]);
  assert.deepEqual(filedSales(...quarters, [...YEAR, 872, "2026-02-20"], [...YEAR, 872, "2026-04-20"]), [350, 687, 994], "the same report filed twice is one");
});

test("a year that's off while those on both sides agree is left out", () => {
  const years = (...vals: number[]) => filedSales(...vals.map((val, i): [string, string, number] => [`${2021 + i}-01-01`, `${2021 + i}-12-31`, val]));
  assert.deepEqual(years(537e6, 6.3e6, 461e6), [537e6, 461e6]);
  assert.deepEqual(years(15e6, 10815e6, 2.6e6), [15e6, 2.6e6]);
  assert.deepEqual(years(2e6, 700e6, 3e6), [2e6, 700e6, 3e6], "a drug maker's one good year");
  assert.deepEqual(years(500e6, 40e6, 450e6), [500e6, 40e6, 450e6], "a year with hardly any travel");
  const beside: [string, string, number][] = [["2024-01-01", "2024-12-31", 915e6], ["2026-01-01", "2026-12-31", 371e6]], year = [...YEAR, 1.2e6] as [string, string, number];
  assert.deepEqual(filedSales(...beside, year, [...FIRST, 0.94e6], [...HALF, 1.1e6], [...NINE, 1.19e6]), [915e6, 0.94e6, 1.1e6, 1.19e6, 1.2e6, 371e6], "its own quarters bear it out");
  const small = [...beside, year, [...FIRST, 0.94e6], [...HALF, 1.1e6], [...NINE, 1.19e6]].map(([start, end, val]): [string, string, number, string, string] => [start as string, end as string, val as number, "10-K", "2027-02-20"]);
  assert.ok(!salesOf(reports({ Revenues: small, CostOfGoodsSold: [[...YEAR, 700e6, "10-K", "2027-02-20"]] }), "USD").some((v) => v.val === 1.2e6), "but not if what was sold cost far more");
  assert.deepEqual(filedSales(...beside, year, [...FIRST, 200e6], [...HALF, 400e6], [...NINE, 600e6]), [915e6, 200e6, 400e6, 600e6, 371e6]);
  assert.deepEqual(years(537e6, 6.3e6), [537e6, 6.3e6], "with nothing after it, nothing tells");
});

test("a report filed again wholly in thousands gives way to the first one, by the line's other periods", () => {
  const years = [2021, 2022, 2023, 2024].map((y, i): [string, string, number, string, string] => [`${y}-01-01`, `${y}-12-31`, 390_000 + 10_000 * i, "10-K", `${y + 1}-03-01`]), read = (data: CompanyFacts) => salesOf(data, "USD").map((v) => v.val);
  const right = years.map(([, , val]) => val), again = (val: number): [string, string, number, string, string] => ["2023-01-01", "2023-12-31", val, "10-K", "2025-03-01"];
  assert.deepEqual(read(reports({ Revenues: [...years, again(410)] })), right);
  assert.deepEqual(read(reports({ Revenues: [...years, again(410_000_000)] })), right, "or a thousand times too large");
  assert.deepEqual(read(reports({ Revenues: [...years, again(395_000)] })).toSorted((a, b) => a - b), [390_000, 395_000, 400_000, 420_000], "another figure is news");
});

test("of two figures far apart in one report, the one nearer to costs and profit is all of the sales", () => {
  type Line = [year: number, val: number, accn: string];
  const inReports = (lines: Record<string, Line[]>) => ({ facts: { "us-gaap": Object.fromEntries(Object.entries(lines).map(([tag, list]) => [tag, { units: { USD: list.map(([year, val, accn]) =>
    ({ start: `${year}-01-01`, end: `${year}-12-31`, val, filed: `20${accn}-04-28`, accn, form: "20-F" })) } }])) } }) as unknown as CompanyFacts;
  const read = (lines: Record<string, Line[]>) => salesOf(inReports(lines), "USD").sort((a, b) => a.end.localeCompare(b.end)).map((v) => v.val / 1e6), ALL = "RevenueFromContractWithCustomerIncludingAssessedTax";
  // One business line under the usual name, and zeros for the years before.
  const part = { Revenues: [[2024, 41.48e6, "25"], [2023, 0, "26"], [2024, 0, "26"], [2025, 0.81e6, "26"]] as Line[], [ALL]: [[2023, 34e6, "26"], [2024, 41.48e6, "26"], [2025, 24.52e6, "26"]] as Line[], OperatingExpenses: [[2025, 27.21e6, "26"]] as Line[] };
  assert.deepEqual(read(part), [34, 41.48, 24.52]);
  assert.deepEqual(read({ Revenues: [[2025, 1235e6, "26"]], [ALL]: [[2025, 11.13e6, "26"]], NetIncomeLoss: [[2025, -48.5e6, "26"]] }), [11.13], "or far too large");
  // A lender or landlord that gives no line of costs keeps more than its fees.
  assert.deepEqual(read({ Revenues: [[2025, 100e6, "26"]], [ALL]: [[2025, 4e6, "26"]], NetIncomeLoss: [[2025, 12e6, "26"]] }), [100]);
  // After most of the business was sold, a later report gives the year without it.
  assert.deepEqual(read({ Revenues: [[2024, 43.21e6, "25"], [2024, 0.69e6, "26"]], [ALL]: [[2024, 43.21e6, "25"]], OperatingExpenses: [[2024, 13.53e6, "26"]] }), [0.69]);
});
