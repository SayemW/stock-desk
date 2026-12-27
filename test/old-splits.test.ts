// Earnings from before the five years whose splits come with the prices.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { History, Split } from "../src/shared/types.ts";
import { eachOnce } from "../src/shared/yahoo-chart.ts";

const { download } = await import("../src/server/bulk.ts");
const { downloadCompanies, olderFigures, storedCompany } = await import("../src/server/companies.ts");
const { HttpError } = await import("../src/server/fetch.ts");
const { everySplit, lacksSplit } = await import("../src/server/old-splits.ts");
const { companyRecord } = await import("../src/server/sec.ts");
const { allFigures } = await import("../src/shared/older-figures.ts");

const NOW = Date.parse("2026-12-23T01:00:00Z"), DAY = 86_400_000;
/** As NVDA: 4 for 1 in July 2021 and 10 for 1 in June 2024. */
const old: Split = { date: "2021-07-20", ratio: 4 }, recent: Split = { date: "2024-06-10", ratio: 10 };
const prices = (symbol: string, firstTradeDate: string | null, splits = [recent]): Promise<void> =>
  download([symbol], async (): Promise<History> => ({ symbol, bars: [], splits, dividends: [], firstTradeDate, fetchedAt: "" }), { since: Date.now() + DAY });

test("older splits are asked for once, and the stored ones count for the last five years", async () => {
  let asked = 0;
  const ask = async () => (asked++, [old, recent, { date: "2026-01-02", ratio: 7 }]);
  await prices("NV", "1999-01-22");
  // The one of 2026 isn't among the stored prices' splits: it was found to be none.
  for (let i = 0; i < 2; i++) assert.deepEqual(await everySplit("NV", ask, NOW), { splits: [old, recent] });
  assert.equal(asked, 1);
  await prices("NEW", "2022-02-01");
  assert.deepEqual([await everySplit("NEW", ask, NOW), asked], [{ splits: [recent] }, 1], "all of its days are among the five years");
  await prices("NV", "2015-03-03");
  await everySplit("NV", ask, NOW);
  assert.equal(asked, 2, "the symbol is another company's");
  assert.deepEqual(await everySplit("NV", ask, NOW + 4 * 365 * DAY), { splits: [old, recent] });
  assert.equal(asked, 2);
  await everySplit("NV", ask, NOW + 6 * 365 * DAY);
  assert.equal(asked, 3, "it was last asked before the five years began");
});

test("without an answer it says since when the splits are known, and after a refusal nobody asks for a while", async () => {
  await prices("NO", "1999-01-22");
  let asked = 0;
  const unknown = { splits: [recent], since: "2021-12-23" }, ask = (status: number) => async () => { asked++; throw new HttpError(status, "no"); };
  assert.deepEqual(await everySplit("NO", ask(500), NOW), unknown);
  assert.deepEqual(await everySplit("NO", ask(429), NOW), unknown);
  assert.deepEqual(await everySplit("NO", async () => (asked++, []), NOW + 60_000), unknown);
  assert.equal(asked, 2);
  assert.deepEqual(await everySplit("NO", async () => [old], NOW + 20 * 60_000), { splits: [old, recent] });
});

/** Years to January with the earnings per share as filed, each report with the year before beside it. */
const FILED: [year: number, now: number, before: number][] = [[2019, 6.63, 4.82], [2020, 4.52, 6.63], [2021, 6.9, 4.52], [2022, 3.85, 1.73]];
const year = (end: number, val: number, filed: number) => ({ start: `${end - 1}-02-01`, end: `${end}-01-31`, val, filed: `${filed}-02-26`, form: "10-K", accn: `${filed}` });
const FACTS = { facts: { "us-gaap": {
  EarningsPerShareDiluted: { units: { "USD/shares": FILED.flatMap(([y, now, before]) => [year(y, now, y), year(y - 1, before, y)]) } },
  Revenues: { units: { USD: FILED.map(([y]) => year(y, 1e9 * (y - 2000), y)) } },
} } };

test("a company's old years are on today's shares, and blank as long as the splits aren't known", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) => (String(url).includes("companyfacts") ? new Response(JSON.stringify(FACTS))
    : String(url).includes("submissions") ? new Response(JSON.stringify({ tickers: ["NVX"], sic: "3674", filings: { recent: { form: [], filingDate: [], reportDate: [], accessionNumber: [], items: [], primaryDocument: [], isInlineXBRL: [] }, files: [] } })) : new Response("", { status: 404 })));
  await prices("NVX", "1999-01-22");
  const state = async () => ({ cik: 77, sic: "3674", industry: "Semiconductors", latest: "a" });
  const read = async (oldSplits: () => Promise<Split[]>) => {
    await downloadCompanies(["NVX"], { source: { state, record: companyRecord, oldSplits }, each: 0 });
    return allFigures(storedCompany("NVX")!, olderFigures("NVX")).years.map((y) => [y.end.slice(0, 4), y.eps, y.epsChange && Math.round(y.epsChange), y.sales! / 1e9]);
  };
  const blank = await read(async () => { throw new Error("offline"); });
  assert.deepEqual(blank, [["2019", null, null, 19], ["2020", null, null, 20], ["2021", 0.173, null, 21], ["2022", 0.385, 123, 22]]);
  // Asked again at once, not a day later. The year to January 2019 was last filed in 2020 and the one after it in 2021, both before the split.
  assert.deepEqual(await read(async () => [old, recent]), [["2018", 0.1205, null, 0], ["2019", 0.1658, 38, 19], ["2020", 0.113, -32, 20], ["2021", 0.173, 53, 21], ["2022", 0.385, 123, 22]]);
});

test("A split that Yahoo lists twice, a day apart, counts once", () => {
  // Covenant's 2:1, which its shares made once.
  const twice = [{ date: "2025-01-01", ratio: 2 }, { date: "2025-01-02", ratio: 2 }];
  assert.deepEqual(eachOnce(twice), [{ date: "2025-01-02", ratio: 2 }]);
  // German American's: two of its own, three weeks apart.
  const two = [{ date: "1997-11-03", ratio: 2 }, { date: "1997-11-25", ratio: 1.05 }];
  assert.deepEqual(eachOnce(two), two);
  const same = [{ date: "2023-05-01", ratio: 2 }, { date: "2024-05-01", ratio: 2 }];
  assert.deepEqual(eachOnce(same), same);
});

/** Prices of `days` days up to 23 December, with these splits, of a stock that has traded since 2015. */
const traded = (symbol: string, days: number, splits: Split[]) => download([symbol], async (): Promise<History> => ({
  symbol, splits, dividends: [], firstTradeDate: "2015-05-11", fetchedAt: "",
  bars: Array.from({ length: days }, (_, i) => ({ time: new Date(Date.parse("2026-12-23") - (days - 1 - i) * DAY).toISOString().slice(0, 10), open: 1, high: 1, low: 1, close: 1, volume: 1 })),
}), { since: Date.now() + DAY });

/** As SCNI, whose prices came for the days since its last split alone. */
const SPLITS: Split[] = [{ date: "2022-11-25", ratio: 0.1 }, { date: "2026-08-21", ratio: 0.1 }, { date: "2026-12-19", ratio: 0.25 }];

/** Reads a company as a build does; gives the splits that each reading went by. */
function reader() {
  const read: Split[][] = [], none = { quarters: [], years: [], shares: null, trailing: null, trailing5: null, annuals: [], counts: [] };
  const source = { oldSplits: async () => [], state: async () => ({ cik: 1, sic: "", industry: "", latest: "a 2026-11-01" }), record: async (...[, , splits]: Parameters<typeof companyRecord>) => (read.push(splits ?? []), none as never) };
  return { read, run: (symbol: string, since: number) => downloadCompanies([symbol], { source, since, each: 0 }) };
}

test("with prices that came cut short the splits known from before stay, and one that a whole answer lacks goes", async () => {
  const { read, run } = reader();
  await traded("CUT", 520, SPLITS.slice(0, 2));
  await run("CUT", Infinity);
  await traded("CUT", 5, SPLITS.slice(2));
  await run("CUT", Infinity);
  await traded("CUT", 520, SPLITS.slice(1));
  await run("CUT", Infinity);
  assert.deepEqual(read, [SPLITS.slice(0, 2), SPLITS, SPLITS.slice(1)]);
});

test("a company read without a split that its prices know is read again at once, and only once", async () => {
  const { read, run } = reader();
  await traded("LATE", 5, SPLITS.slice(2));
  for (let i = 0; i < 2; i++) await run("LATE", 0);
  assert.equal(read.length, 1);
  await traded("LATE", 520, SPLITS);
  for (let i = 0; i < 2; i++) await run("LATE", 0);
  assert.deepEqual(read, [SPLITS.slice(2), SPLITS]);
});

test("a split that has just passed the five years of prices doesn't have its company read at every look", async () => {
  await prices("PAST", "2015-05-11", [old, recent]);
  assert.equal(lacksSplit("PAST", [recent], NOW), false);
  assert.equal(lacksSplit("PAST", [recent], Date.parse("2026-07-19")), true, "until then it counts");
});
