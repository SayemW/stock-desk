// Earnings per share that a report gives by class of shares alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { classesIn, kindOf, ofSymbol } from "../src/server/class-eps.ts";
import { changed, shortFigures } from "../src/shared/older-figures.ts";
import { restsOnEstimates } from "../src/shared/shown-eps.ts";
import { epsTitle, markOf } from "../src/web/eps-mark.ts";
import { financials, threeYearsBefore, withoutPerShare } from "../src/server/financials.ts";

const REPORT = { accn: "0-26-5", form: "10-Q", filed: "2026-11-05" };
type Eps = [member: string, value: number, more?: string];
/** A report whose cover has `titles`, each with its symbol and the class it stands under there, and that gives `eps` by class. */
function file(titles: [title: string, symbol: string, member?: string][], eps: Eps[], cik = 7): string {
  const parts = (member = "", more = "") => [member && `<xbrldi:explicitMember dimension="us-gaap:StatementClassOfStockAxis">${member}</xbrldi:explicitMember>`, more && `<xbrldi:explicitMember dimension="us-gaap:BusinessAcquisitionAxis">${more}</xbrldi:explicitMember>`].join("");
  const context = (id: string, inner: string) => `<context id="${id}"><entity><identifier scheme="s">${cik}</identifier>${inner && `<segment>${inner}</segment>`}</entity><period><startDate>2026-07-01</startDate><endDate>2026-09-30</endDate></period></context>`;
  return `<xbrl>${titles.map(([, , member], i) => context(`t${i}`, parts(member))).join("")}${eps.map(([member, , more], i) => context(`e${i}`, parts(member, more))).join("")}
    <unit id="each"><divide><unitNumerator><measure>iso4217:USD</measure></unitNumerator><unitDenominator><measure>shares</measure></unitDenominator></divide></unit>
    ${titles.map(([title, symbol], i) => `<dei:Security12bTitle contextRef="t${i}" id="a${i}">${title}</dei:Security12bTitle><dei:TradingSymbol contextRef="t${i}" id="b${i}">${symbol}</dei:TradingSymbol>`).join("")}
    ${eps.map(([, value], i) => `<us-gaap:EarningsPerShareDiluted contextRef="e${i}" decimals="2" unitRef="each">${value}</us-gaap:EarningsPerShareDiluted>`).join("")}</xbrl>`;
}
const read = (...asked: Parameters<typeof file>) => classesIn(file(...asked), 7, REPORT);
const valueOf = (symbol: string, ...reports: ReturnType<typeof read>[]) => ofSymbol(reports, symbol).map(({ facts }) => facts!["us-gaap"]!.EarningsPerShareDiluted!.units["USD/shares"]![0]!.val);

test("a title on the cover and a class's name in the accounts are brought to one", () => {
  const all = ["Class&#160;A Common Stock".replace("&#160;", " "), "us-gaap:CommonClassAMember", "brka:EquivalentClassAMember", "ares:ClassACommonStockAndNonVotingCommonStockMember", "Class B-1 common stock", "v:CommonClassB1Member", "Common Units", "us-gaap:CommonStockMember", "coke:CommonClassUndefinedMember", "American Depositary Shares", "bp:AmericanDepositaryShareMember"];
  assert.deepEqual(all.map(kindOf), ["A", "A", "A", "A", "B1", "B1", "common", "common", "common", "ADS", "ADS"]);
  assert.deepEqual(["us-gaap:SeriesAPreferredStockMember", "iq:CommonClassAAndClassBMember", "4.625% Notes due 2061", "Rights to purchase", "Subordinate Voting Shares", ""].map(kindOf), [null, null, null, null, null, null]);
  // Not what's left over: each of these has earnings of its own in some accounts.
  assert.deepEqual(["us-gaap:RestrictedStockMember", "one:ParticipatingSecuritiesMember", "us-gaap:GeneralPartnerMember", "one:FounderSharesMember", "one:NonvotingCommonStockMember", "one:NonRedeemableOrdinarySharesMember", "one:UnvestedCommonStockMember", "one:ClassARestrictedStockMember"].map(kindOf), Array(8).fill(null));
  assert.deepEqual(["Common Stock (and associated Preferred Stock Purchase Rights)", "Common Shares of Beneficial Interest", "Sponsored ADR"].map(kindOf), ["common", "common", "ADS"]);
});

test("each symbol gets the earnings of its own class, by the title beside it on the cover", () => {
  const both = read([["Class A Common Stock", "BRK.A", "us-gaap:CommonClassAMember"], ["Class B Common Stock", "BRK.B", "us-gaap:CommonClassBMember"]], [["brka:EquivalentClassAMember", 15502], ["brka:EquivalentClassBMember", 10.33]]);
  assert.deepEqual([valueOf("BRK.A", both), valueOf("BRK.B", both), valueOf("BRK.C", both)], [[15502], [10.33], []]);
  // One listed class, without a name for it on the cover; the other's is many times as much.
  const erie = read([["Class&#160;A common stock,", "ERIE"]], [["us-gaap:CommonClassAMember", 3.48], ["us-gaap:CommonClassBMember", 586]]);
  assert.deepEqual(valueOf("ERIE", erie), [3.48]);
  assert.deepEqual(valueOf("CRD.A", read([["Class A Common Stock", "CRD-A"]], [["us-gaap:CommonClassAMember", 0.31]])), [0.31]);
  assert.deepEqual(valueOf("OVID", read([["Common Stock", "OVID"]], [["us-gaap:SeriesAPreferredStockMember", -168.01], ["us-gaap:CommonStockMember", -0.1]])), [-0.1]);
});

test("there is none where the class that trades has no figure of its own, or nothing tells which it is", () => {
  const none = (...asked: Parameters<typeof file>) => assert.deepEqual(valueOf("ONE", read(...asked)), []);
  none([["American Depositary Shares", "ONE"]], [["us-gaap:CommonClassAMember", 1.47]]);
  none([["Class A Common Stock", "ONE"]], [["us-gaap:CommonClassBMember", 2]]);
  none([["Common Stock", "ONE"]], [["us-gaap:CommonStockMember", 2], ["one:OtherCommonMember", 3]]);
  none([["Common Stock", "ONE"]], [["us-gaap:CommonStockMember", 2, "one:BoughtMember"]]);
  none([["Common Stock", "ONE"]], [["us-gaap:CommonStockMember", 2]], 8);
  none([], [["us-gaap:CommonStockMember", 2]]);
  none([["Common Stock", "ONE"]], [["us-gaap:RestrictedStockMember", 2]]);
  // Two symbols of one class: the accounts' "Series A" can be either's.
  none([["Series A Liberty Formula One Common Stock", "ONE", "one:FormulaOneSeriesAMember"], ["Series A Liberty Live Common Stock", "TWO", "one:LiveSeriesAMember"]], [["one:LiveSeriesAMember", 2]]);
});

test("another kind of share beside the common one doesn't hide it", () => {
  assert.deepEqual(valueOf("ONE", read([["Common Stock", "ONE"]], [["us-gaap:RestrictedStockMember", 5], ["one:NonvotingCommonStockMember", 4], ["us-gaap:CommonStockMember", 2]])), [2]);
});

test("all periods are of the class that the newest report names", () => {
  const now = read([["Class A Common Stock", "ONE"]], [["us-gaap:CommonClassAMember", 3], ["us-gaap:CommonStockMember", 9]]), before = read([["Common Stock", "ONE"]], [["us-gaap:CommonClassAMember", 2], ["us-gaap:CommonStockMember", 8]]);
  assert.deepEqual([valueOf("ONE", now, now), valueOf("ONE", now, before), valueOf("ONE", before, now)], [[3, 3], [3], [8]]);
});

test("only reports that have accounts and no earnings per share for the whole company are read for it", () => {
  const fact = (accn: string) => ({ end: "2026-09-30", val: 1, filed: "2026-11-05", accn }), report = (accn: string) => ({ accn, form: "10-Q", end: "2026-09-30", filed: "2026-11-05" });
  const facts = { "us-gaap": { Revenues: { units: { USD: [fact("one"), fact("two")] } }, EarningsPerShareBasic: { units: { "USD/shares": [fact("two")] } } } };
  assert.deepEqual(withoutPerShare({ facts }, ["one", "two", "three"].map(report)).map((r) => r.accn), ["one"]);
  assert.deepEqual(withoutPerShare({ facts: {} }, [report("one")]), []);
});

test("where two classes are listed, a year for the whole company gives no quarter with a class's nine months", () => {
  // Biglari's own: the year in SEC's data, -143.86, is class A's, and class B earns a fifth of that a share.
  const year = { start: "2025-01-01", end: "2025-12-31", val: -143.86, filed: "2026-02-28", accn: "year" }, months = (cover: Record<string, string>) =>
    ({ cover, facts: { B: { facts: { "us-gaap": { EarningsPerShareDiluted: { units: { "USD/shares": [{ start: "2025-01-01", end: "2025-09-30", val: 9.46, filed: "2025-11-07", accn: "nine" }] } } } } } } });
  const last = (cover: Record<string, string>) => {
    const own = ofSymbol([months(cover)], "BH")[0]!.facts!["us-gaap"]!.EarningsPerShareDiluted!.units["USD/shares"]!;
    return financials({ facts: { "us-gaap": { EarningsPerShareDiluted: { units: { "USD/shares": [year, ...own] } } } } }, []).quarters.at(-1)?.eps;
  };
  assert.equal(last({ "BH.A": "A", BH: "B" }), undefined);
  assert.equal(last({ BH: "B" }), -153.32, "with one listed class the year is its own");
});

test("beside the newest reports the yearly one of three years before is read, which has the years that growth goes back to", () => {
  const report = (form: string, end: string) => ({ form, end, accn: `${form} ${end}`, filed: end });
  const all = [report("10-Q", "2026-09-30"), report("10-K", "2025-12-31"), report("10-K", "2024-12-31"), report("10-Q", "2022-12-30"), report("10-K", "2022-12-31"), report("10-K", "2021-12-31")];
  assert.equal(threeYearsBefore(all)?.accn, "10-K 2022-12-31");
  assert.equal(threeYearsBefore(all.slice(0, 3)), undefined);
  assert.equal(threeYearsBefore([]), undefined);
});

test("figures by class from the newest reports leave the estimates of the periods before them", () => {
  // Marcus: its reports of 2025 on are read by class, those of 2024 aren't, and its profit and shares are known for all.
  const quarter = (year: number, val: number) => ({ start: `${year}-07-01`, end: `${year}-09-30`, val, filed: `${year}-11-05`, accn: `r${year}` }), years = [2024, 2025, 2026];
  const own = ofSymbol([{ cover: { MCS: "common" }, facts: { common: { facts: { "us-gaap": { EarningsPerShareDiluted: { units: { "USD/shares": [quarter(2025, 0.52), quarter(2026, 0.6)] } } } } } } }], "MCS")[0]!.facts!["us-gaap"]!;
  const known = (count: number) => ({
    NetIncomeLoss: { units: { USD: years.map((year, i) => quarter(year, [23.3e6, 16.2e6, 18.4e6][i]!)) } },
    WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: years.map((year) => quarter(year, count)) } },
  });
  const all = (count: number, more = own) => financials({ facts: { "us-gaap": { ...known(count), ...more } } }, []).quarters.map((q) => q.eps);
  assert.deepEqual(all(32e6), [0.7281, 0.52, 0.6]);
  const marked = financials({ facts: { "us-gaap": { ...known(32e6), ...own } } }, []).quarters;
  assert.deepEqual(marked.map((q) => q.epsWorkedOut ?? false), [true, false, false], "only what isn't filed says so");
  assert.equal(marked[1]!.epsChange!.toFixed(1), "-28.6", "and the change from it stays");
  assert.deepEqual(changed(shortFigures({ quarters: marked, years: [], missing: [] }), (f) => f).quarters.workedOut, [0], "in the short form of older quarters too");
  assert.deepEqual([marked, marked.slice(1)].map(restsOnEstimates), [true, false]);
  assert.deepEqual(marked.map(markOf), ["~", "", ""]);
  assert.deepEqual(marked.map((q) => epsTitle(q).slice(0, 14)), ["~ Our estimate", "", ""], "and says so when pointed at");
  assert.deepEqual(all(41e6), [0.52, 0.6], "per ADS, or of a class that earns less, they aren't of one kind with ours");
  assert.deepEqual(all(32e6, { EarningsPerShareDiluted: { units: { "USD/shares": [quarter(2025, 0.52)] } } }), [0.52, 0.575], "what a company gave itself still ends them");
});

test("a quarter that is the difference with a figure worked out isn't as filed either", () => {
  const total = (months: number, val: number) => ({ start: "2025-01-01", end: months === 9 ? "2025-09-30" : "2025-12-31", val, filed: "2026-02-20", accn: `m${months}` });
  const facts = { NetIncomeLoss: { units: { USD: [total(9, 9e6), total(12, 14e6)] } }, WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: [total(9, 1e7), total(12, 1e7)] } } };
  const { quarters, years } = financials({ facts: { "us-gaap": facts } }, []);
  assert.deepEqual([quarters, years].map((list) => list.map((p) => [p.eps, p.epsDerived, p.epsWorkedOut])), [[[0.5, true, true]], [[1.4, false, true]]]);
});
