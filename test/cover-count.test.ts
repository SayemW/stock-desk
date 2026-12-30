// The number of shares on a report's cover, where it's given for each class alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { classesIn, type Classes } from "../src/server/class-eps.ts";
import { coverSum, withoutCover } from "../src/server/cover-count.ts";
import { withCover } from "../src/server/own-files.ts";
import { shareCounts } from "../src/server/facts.ts";
import { HttpError } from "../src/server/fetch.ts";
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
  assert.deepEqual(read([[[A], 100], [[B], 20]]), [{ end: "2026-10-30", val: 120, ...REPORT, byClass: true }]);
  assert.deepEqual(read([[[A], 100, "2026-10-28"], [[A], 101, "2026-10-29"], [[A], 101, "2026-10-29"], [[B], 20, "2026-10-28"]]), [{ end: "2026-10-29", val: 121, ...REPORT, byClass: true }]);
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

const REPORTS = ["2026-11-05", "2026-08-05", "2026-05-05"].map((filed, i) => {
  const accn = `0-26-${5 - i}`;
  return { accn, form: "10-Q", end: ["2026-09-30", "2026-06-30", "2026-03-31"][i]!, filed, file: { cik: 7, url: accn } };
});
const [LAST, BEFORE] = REPORTS as [typeof REPORTS[number], typeof REPORTS[number]];

test("the newest report is read for it, and the one before if need be, unless SEC's data has its number", () => {
  const given = (accn: string) => ({ facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-07-30", val: 1, filed: "2026-08-05", accn }] } } } } });
  assert.deepEqual([withoutCover(given(BEFORE.accn), REPORTS), withoutCover(given(LAST.accn), REPORTS), withoutCover({}, REPORTS), withoutCover({}, [{ ...LAST, form: "20-F" }])], [[LAST], [], [LAST, BEFORE], []]);
});

/** The number of shares shown when SEC's data has the averages of these reports, `known` are listed, and these files can be had: their covers' sums, or null for one that gives none. */
async function shown(averages: [typeof LAST, number][], known: typeof REPORTS, files: Record<string, number | null>) {
  const data = { facts: { "us-gaap": { WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: averages.map(([{ accn, form, end, filed }, val]) => ({ start: `${end.slice(0, 5)}0${Number(end.slice(5, 7)) - 2}-01`, end, val, accn, form, filed })) } } } } };
  const all = await withCover(data, known, async ({ accn, form, end, filed }) => {
    const val = files[accn];
    if (val === undefined) throw new HttpError(404, accn);
    return { classes: { facts: {}, cover: {} } as Classes, cover: val === null ? {} : { facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end, val, accn, form, filed, byClass: true }] } } } } } };
  });
  return shareCounts(all, [], Date.parse("2026-11-07")).at(-1)?.shares;
}

test("a new report whose own file isn't read yet leaves the number of the cover before", async () => {
  const both: [typeof LAST, number][] = [[BEFORE, 130], [LAST, 132]], covers = { [BEFORE.accn]: 606, [LAST.accn]: 610 };
  assert.equal(await shown([[BEFORE, 130]], REPORTS.slice(1), covers), 606, "before the new report");
  assert.equal(await shown(both, REPORTS.slice(1), covers), 606, "its average is there, and it isn't listed");
  assert.equal(await shown(both, REPORTS, { [BEFORE.accn]: 606 }), 606, "it's listed, and its file can't be had");
  assert.equal(await shown(both, REPORTS, covers), 610, "its file is there");
});

test("where no cover gives a sum, the new report's average counts at once", async () => {
  const both: [typeof LAST, number][] = [[BEFORE, 130], [LAST, 132]];
  assert.equal(await shown(both, REPORTS.slice(1), { [BEFORE.accn]: null }), 132);
  assert.equal(await shown(both, REPORTS, { [BEFORE.accn]: 606, [LAST.accn]: null }), 132, "the new cover was read, and has none");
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
