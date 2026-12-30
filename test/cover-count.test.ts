// The number of shares on a report's cover, where it's given for each class alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { classesIn } from "../src/server/class-eps.ts";
import { coverSum, withoutCover } from "../src/server/cover-count.ts";
import { byRow, COVER_ROWS, unfitRows } from "../src/server/cover-rows.ts";

const REPORT = { accn: "0-26-5", form: "10-Q", filed: "2026-11-05" };
type Part = [axis: string, member: string];
const A: Part = ["us-gaap:StatementClassOfStockAxis", "us-gaap:CommonClassAMember"], B: Part = ["us-gaap:StatementClassOfStockAxis", "us-gaap:CommonClassBMember"];

/** What is read from a report with these numbers on its cover, and these earnings per share. */
function read(covers: [parts: Part[], shares: number, day?: string][], eps: [Part, number][] = [], { cik = 7, listed = [] as string[] } = {}) {
  const context = (id: string, parts: Part[], period: string) => `<context id="${id}"><entity><identifier scheme="s">${cik}</identifier>${parts.length ? `<segment>${parts.map(([axis, member]) => `<xbrldi:explicitMember dimension="${axis}">${member}</xbrldi:explicitMember>`).join("")}</segment>` : ""}</entity><period>${period}</period></context>`;
  const xml = `<xbrl><unit id="each"><divide><unitNumerator><measure>iso4217:USD</measure></unitNumerator><unitDenominator><measure>shares</measure></unitDenominator></divide></unit>
    ${covers.map(([parts, , day = "2026-10-30"], i) => context(`c${i}`, parts, `<instant>${day}</instant>`)).join("")}${eps.map(([part], i) => context(`e${i}`, [part], "<startDate>2026-07-01</startDate><endDate>2026-09-30</endDate>")).join("")}
    ${covers.map(([, shares], i) => `<dei:EntityCommonStockSharesOutstanding contextRef="c${i}" decimals="INF" unitRef="shares">${shares}</dei:EntityCommonStockSharesOutstanding>`).join("")}
    ${listed.map((title, i) => `<dei:Security12bTitle contextRef="t${i}">${title}</dei:Security12bTitle><dei:TradingSymbol contextRef="t${i}">T${i}</dei:TradingSymbol>`).join("")}
    ${eps.map(([, value], i) => `<us-gaap:EarningsPerShareBasic contextRef="e${i}" decimals="2" unitRef="each">${value}</us-gaap:EarningsPerShareBasic>`).join("")}</xbrl>`;
  return coverSum(xml, 7, classesIn(xml, 7, REPORT), REPORT).facts?.dei?.EntityCommonStockSharesOutstanding?.units.shares;
}

test("the classes on a cover are added, each once and by its latest day", () => {
  assert.deepEqual(read([[[A], 100], [[B], 20]]), [{ end: "2026-10-30", val: 120, ...REPORT }]);
  assert.deepEqual(read([[[A], 100, "2026-10-28"], [[A], 101, "2026-10-29"], [[A], 101, "2026-10-29"], [[B], 20, "2026-10-28"]]), [{ end: "2026-10-29", val: 121, ...REPORT }]);
});

test("a cover with the whole needs no sum, and what is of a subsidiary or another company isn't added", () => {
  assert.equal(read([[[A], 100], [[B], 20], [[], 120]]), undefined);
  assert.deepEqual(read([[[A], 100], [[["dei:LegalEntityAxis", "one:SubsidiaryMember"]], 7], [[A, ["dei:LegalEntityAxis", "one:SubsidiaryMember"]], 9]])?.map((f) => f.val), [100]);
  assert.equal(read([[[A], 100]], [], { cik: 8 }), undefined);
});

test("classes that earn differently a share aren't added, those that earn the same or say nothing are", () => {
  const covers: Parameters<typeof read>[0] = [[[A], 100], [[B], 20]];
  assert.equal(read(covers, [[A, 15502], [B, 10.33]]), undefined);
  assert.equal(read(covers, [[A, 1.5], [B, 1.5]])?.[0]!.val, 120);
  assert.equal(read(covers, [[A, 1.5]])?.[0]!.val, 120);
});

const named = (name: string): Part => ["us-gaap:StatementClassOfStockAxis", `one:${name}Member`];

test("preferred shares, warrants and receipts on a cover are no shares of their own", () => {
  const beside = ["SeriesBMandatoryConvertiblePreferredStock", "PreferredUnits", "PreFundedWarrants", "SeniorNotes520Due2047", "AmericanDepositaryShare", "Adr"];
  assert.deepEqual(read([[[A], 100], ...beside.map((name): [Part[], number] => [[named(name)], 30])])?.map((f) => f.val), [100]);
});

test("the whole under a name of its own beside its parts isn't added to them", () => {
  assert.equal(read([[[named("CommonClassAAndCommonClassB")], 120], [[A], 100], [[B], 20]])?.[0]!.val, 120);
  assert.equal(read([[[A], 100], [[B], 100]])?.[0]!.val, 200, "two classes can be as large as each other");
});

test("a cover that gives only a class that isn't listed is no number of the company", () => {
  const listed = ["Class&#160;A common stock, par value $0.001 per share"];
  assert.deepEqual([read([[[B], 138]], [], { listed }), read([[[A], 100]], [], { listed })?.[0]!.val, read([[[A], 100], [[B], 138]], [], { listed })?.[0]!.val], [undefined, 100, 238]);
});

test("only the newest report is read for it, and only if its number is missing", () => {
  const reports = [{ accn: "0-26-5", form: "10-Q", end: "2026-09-30", filed: "2026-11-05" }, { accn: "0-26-3", form: "10-Q", end: "2026-06-30", filed: "2026-08-05" }];
  const given = (accn: string) => ({ facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-07-30", val: 1, filed: "2026-08-05", accn }] } } } } });
  assert.deepEqual([withoutCover(given("0-26-3"), reports), withoutCover(given("0-26-5"), reports), withoutCover({}, [{ ...reports[0]!, form: "20-F" }])], [[reports[0]], [], []]);
});

test("a class that a row names isn't counted, and a row that fits the cover no more is noticed", () => {
  const rows = [{ cik: 1, symbol: "VOTE", without: "CommonClassBMember", why: "", source: "" }, { cik: 2, symbol: "MEAN", why: "", source: "" }];
  const cover = new Map([["us-gaap:CommonClassAMember", 498], ["us-gaap:CommonClassBMember", 393]]), only = new Map([["us-gaap:CommonClassAMember", 498]]);
  assert.deepEqual([...byRow(1, cover, rows)], [...only]);
  assert.deepEqual([byRow(2, cover, rows).size, byRow(3, cover, rows).size], [0, 2], "the average instead, and no row");
  assert.deepEqual([...unfitRows], []);
  assert.equal(byRow(1, only, rows).size, 0, "the average until somebody has looked");
  assert.deepEqual([...unfitRows], ["VOTE"]);
});

test("each row has a company of its own, a reason and a source", () => {
  assert.equal(new Set(COVER_ROWS.map((r) => r.cik)).size, COVER_ROWS.length);
  assert.ok(COVER_ROWS.every((r) => r.why && r.source.startsWith("https://www.sec.gov/")));
});
