// The number of shares on a report's cover, where it's given for each class alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { classesIn } from "../src/server/class-eps.ts";
import { coverSum, withoutCover } from "../src/server/cover-count.ts";
import { olderCovers, withCovers } from "../src/server/own-files.ts";
import { shareCounts, type CompanyFacts } from "../src/server/facts.ts";
import type { Report } from "../src/server/financials.ts";
import type { Split } from "../src/shared/types.ts";
import { HttpError } from "../src/server/fetch.ts";
import { byRow, COVER_ROWS, takesAverage, unfitRows, withoutCovers } from "../src/server/cover-rows.ts";

const REPORT = { accn: "0-26-5", form: "10-Q", filed: "2026-11-05" }, PERIOD = "2026-09-30";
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
  return coverSum(xml, 7, classesIn(xml, 7, REPORT), { ...REPORT, end: PERIOD }).facts?.dei?.EntityCommonStockSharesOutstanding?.units.shares;
}

test("the classes on a cover are added, each once and by its latest day", () => {
  assert.deepEqual(read([[[A], 100], [[B], 20]]), [{ end: "2026-10-30", val: 120, ...REPORT, byClass: true }]);
  assert.deepEqual(read([[[A], 100, "2026-10-28"], [[A], 101, "2026-10-29"], [[A], 101, "2026-10-29"], [[B], 20, "2026-10-28"]]), [{ end: "2026-10-29", val: 121, ...REPORT, byClass: true }]);
});

test("a cover whose day is before the report's period counts as of the day it was filed", () => {
  assert.deepEqual(read([[[A], 100, "2025-10-30"], [[B], 20, "2025-10-30"]])?.map((f) => [f.end, f.val]), [["2026-11-05", 120]]);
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

const REPORTS = ["2026-11-05", "2026-08-05", "2026-05-05", "2026-02-20"].map((filed, i) => {
  const accn = `0-26-${5 - i}`;
  return { accn, form: i === 3 ? "10-K" : "10-Q", end: ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31"][i]!, filed, file: { cik: 7, url: accn } };
});
type One = typeof REPORTS[number];
const [LAST, BEFORE, SPRING, YEAR] = REPORTS as [One, One, One, One];
const coverFact = ({ accn, form, end, filed }: One, val: number): CompanyFacts => ({ facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end, val, accn, form, filed, byClass: true }] } } } } });

test("of the last eight reports those are read whose number SEC's data lacks, the newest first", () => {
  const given = (accn: string) => ({ facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-07-30", val: 1, filed: "2026-08-05", accn }] } } } } });
  assert.deepEqual([withoutCover(given(BEFORE.accn), REPORTS), withoutCover({}, [{ ...LAST, form: "20-F" }])], [[LAST, SPRING, YEAR], []]);
  assert.equal(withoutCover({}, Array.from({ length: 12 }, (_, i) => ({ ...LAST, accn: `${i}` }))).length, 8);
});

/** What a file gives: its cover's sum, null for none, or an error in its place. */
type Files = Record<string, number | null | Error>;
const files = (all: Files, kept: Files = {}) => {
  const asked: string[] = [], sum = (r: Report, val: number | null) => (val === null ? {} : coverFact(r as One, val));
  return { asked, kept: (r: Report) => (r.accn in kept ? sum(r, kept[r.accn] as number | null) : null), read: async (r: Report) => {
    asked.push(r.accn);
    const val = r.accn in all ? all[r.accn]! : new HttpError(404, r.accn);
    if (val instanceof Error) throw val;
    return sum(r, val);
  } };
};
const averages = (list: [One, number][]): CompanyFacts => ({ facts: { "us-gaap": { WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: list.map(([{ accn, form, end, filed }, val]) => ({ start: `${end.slice(0, 5)}0${Number(end.slice(5, 7)) - 2}-01`.replace("010-", "10-"), end, val, accn, form, filed })) } } } } });
const TODAY = Date.parse("2026-11-07");
const shares = (facts: CompanyFacts, splits: Split[] = []) => shareCounts(facts, splits, TODAY).map((c) => c.shares);
const numbers = async (data: CompanyFacts, known: One[], covers: ReturnType<typeof files>) => shares((await withCovers(data, known, covers)).facts);
const ALL: Files = { [YEAR.accn]: 590, [SPRING.accn]: 600, [BEFORE.accn]: 606, [LAST.accn]: 610 };

test("a company's counts are all from covers or all averages", async () => {
  const data = averages([[YEAR, 120], [SPRING, 125], [BEFORE, 130], [LAST, 132]]);
  assert.deepEqual(await numbers(data, REPORTS, files(ALL)), [590, 600, 606, 610]);
  assert.deepEqual(await numbers(data, REPORTS, files({ ...ALL, [SPRING.accn]: null })), [590, 606, 610], "one that gives no sum is left out");
  const none = files({ ...ALL, [LAST.accn]: null });
  assert.deepEqual([await numbers(data, REPORTS, none), none.asked], [[120, 125, 130, 132], [LAST.accn]], "the newest gives none: the older ones aren't asked for");
});

test("a new report whose own file isn't read yet leaves the number of the cover before", async () => {
  const both = averages([[BEFORE, 130], [LAST, 132]]), known = REPORTS.slice(0, 2), before = files({ [BEFORE.accn]: 606 });
  assert.deepEqual(await numbers(averages([[BEFORE, 130]]), [BEFORE], before), [606], "before the new report");
  assert.deepEqual(await numbers(both, [BEFORE], before), [606], "its average is there, and it isn't listed");
  assert.deepEqual(await numbers(both, known, before), [606], "it's listed, and its file can't be had");
  assert.deepEqual(await numbers(both, known, files(ALL)), [606, 610], "its file is there");
  assert.deepEqual(await numbers(both, [BEFORE], files({ [BEFORE.accn]: null })), [130, 132], "no cover ever gave a sum: the new average counts at once");
});

test("covers from before and after a split are all on today's shares", async () => {
  const { facts } = await withCovers({}, REPORTS, files({ [YEAR.accn]: 59, [SPRING.accn]: 60, [BEFORE.accn]: 606, [LAST.accn]: 610 }));
  assert.deepEqual(shares(facts, [{ date: "2026-06-10", ratio: 10 }]), [590, 600, 606, 610]);
  const back = await withCovers({}, REPORTS, files({ [YEAR.accn]: 5900, [SPRING.accn]: 6000, [BEFORE.accn]: 606, [LAST.accn]: 610 }));
  assert.deepEqual(shares(back.facts, [{ date: "2026-06-10", ratio: 0.1 }]), [590, 600, 606, 610]);
});

test("a night that can't read all covers has the newest, and the next one reads on", async () => {
  const data = averages([[YEAR, 120], [SPRING, 125], [BEFORE, 130], [LAST, 132]]);
  const down = await withCovers(data, REPORTS, files({ ...ALL, [SPRING.accn]: new HttpError(502, "x"), [YEAR.accn]: new Error("offline") }));
  assert.deepEqual([shares(down.facts), down.unread], [[606, 610], true]);
  const gone = await withCovers(data, REPORTS, files({ ...ALL, [SPRING.accn]: new HttpError(404, "x") }));
  assert.deepEqual([shares(gone.facts), gone.unread], [[590, 606, 610], false], "a file that isn't there isn't waited for");
  await assert.rejects(withCovers(data, REPORTS, files({ ...ALL, [YEAR.accn]: new HttpError(403, "x") })), HttpError, "refused: the company stays as it was");
  Object.assign(olderCovers, { since: Date.now(), spent: Infinity });
  const late = files(ALL, { [SPRING.accn]: 600 }), first = await withCovers(data, REPORTS, late);
  assert.deepEqual([shares(first.facts), first.unread, late.asked], [[600, 610], true, [LAST.accn]], "no time left: the newest, and what is kept");
  Object.assign(olderCovers, { since: 0 });
  const next = files(ALL, { [SPRING.accn]: 600, [LAST.accn]: 610 }), second = await withCovers(data, REPORTS, next);
  assert.deepEqual([shares(second.facts), second.unread, next.asked], [[590, 600, 606, 610], false, [BEFORE.accn, YEAR.accn]]);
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

test("where a row takes the average, the one class on the covers in SEC's data doesn't count", () => {
  const row = { cik: 1, symbol: "MEAN", why: "", source: "" };
  assert.deepEqual([1, 2, 3].map((cik) => takesAverage(cik, [row, { ...row, cik: 2, without: "CommonClassBMember" }])), [true, false, false]);
  const one = [BEFORE, LAST].map(({ accn, form, end, filed }) => ({ end, val: 250, accn, form, filed }));
  const data: CompanyFacts = { facts: { ...averages([[YEAR, 813], [SPRING, 817], [BEFORE, 818], [LAST, 824]]).facts, dei: { EntityCommonStockSharesOutstanding: { units: { shares: one } } } } };
  assert.deepEqual([shares(data), shares(withoutCovers(data)), shares(withoutCovers(averages([[LAST, 824]])))], [[250, 250], [813, 817, 818, 824], [824]]);
});

test("each row has a company of its own, a reason and a source", () => {
  assert.equal(new Set(COVER_ROWS.map((r) => r.cik)).size, COVER_ROWS.length);
  assert.ok(COVER_ROWS.every((r) => r.why && r.source.startsWith("https://www.sec.gov/")));
});
