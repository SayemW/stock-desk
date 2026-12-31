import assert from "node:assert/strict";
import { test } from "node:test";
import { shortBars, shortTable } from "../src/shared/files.ts";
import { shortFigures, type ShortFigures } from "../src/shared/older-figures.ts";
import { stockFile, type MarketFile } from "../src/shared/ready.ts";
import type { StockValues } from "../src/shared/measure-types.ts";
import type { Bar, Company, Financials, History, Market, Row, YahooCount } from "../src/shared/types.ts";
import type { CompanyNumbers } from "../src/shared/company-numbers.ts";
import { makeDesk } from "../src/web/desk.ts";
import { Refused } from "../src/web/own.ts";

const END = "2026-12-21", DAY = 86_400_000;
/** So many days in a row up to the last session, each a dollar higher. */
const bars = (days: number): Bar[] => Array.from({ length: days }, (_, i) => {
  const close = 100 + i;
  return { time: new Date(Date.parse(END) - (days - 1 - i) * DAY).toISOString().slice(0, 10), open: close, high: close + 1, low: close - 1, close, volume: 1000 };
});
const company: Company = {
  symbol: "OLD", sic: "3674", industry: "Semiconductors", years: [], shares: 1000,
  quarters: ["2026-03-31", "2026-06-30", "2026-09-30"].map((end) => ({ end, eps: 1, sales: 100, epsChange: 10, salesChange: 5, filed: end })) as unknown as Company["quarters"],
  annual: { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null },
};
/** One quarter more than the company is stored with. */
const older = shortFigures({ quarters: [{ ...company.quarters[0]!, start: "2025-10-01", end: "2025-12-31", announced: "2026-02-01" }], years: [] });
const stock = (symbol: string, days: number, firstTrade: string | null, more: { company?: Company; older?: ShortFigures | null; receipt?: boolean; yahooCount?: YahooCount } = {}) =>
  stockFile({ updated: `${END}T22:30:00.000Z`, symbol, name: symbol, exchange: "NYSE", bars: bars(days), splits: [], dividends: [], firstTrade, company: null, older: null, announced: null, strengthBefore: [], ...more,
    owners: { quarters: [], largest: [] }, measured: { symbol, name: symbol, values: { price: 100 + days - 1, combined: 91 }, priceDay: END, partial: false, before: null } });

const symbols = ["OLD", "NEW", "ABR", "HALF"], blank = symbols.map(() => null);
const market: Market = { days: [], expected: 4, complete: true };
const files: Record<string, unknown> = {
  first: shortTable({ asOf: END, updated: `${END}T22:30:00.000Z`, symbols, names: symbols, columns: {
    priceDay: symbols.map(() => END), price: [829, 129, 829, 400], change: [1, 2, 3, 4], volumeVsAverage: blank, offHigh: blank, epsChange0: blank, salesChange0: blank,
    marketValue: [829_000, null, null, null], description: ["Semiconductors", null, null, null], partial: blank, epsEstimated: blank, avgVolume: blank, "changeOver:12:m": blank,
  } }),
  market: { day: END, updated: `${END}T22:30:00.000Z`, market, indexes: { "^GSPC": shortBars(bars(730)) } } satisfies MarketFile,
  "index/^IXIC": shortBars(bars(700)),
  // Yahoo lacked its newest day.
  "index/^DJI": shortBars(bars(700).slice(0, -1)),
  "weeks/^GSPC": shortBars(bars(1500)),
  "stock/OLD": stock("OLD", 730, "1999-01-04", { company, older, yahooCount: { shares: company.shares!, day: "2026-09-30" } }),
  "stock/NEW": stock("NEW", 30, "2026-11-20"),
  "stock/ABR": stock("ABR", 730, null, { company, receipt: true }),
  "stock/HALF": stock("HALF", 300, null),
  // An unexplained jump on the last day: what came before was left out on purpose.
  "stock/HELD": stock("HELD", 1, "1999-01-04"),
};
function desk() {
  const fetched: string[] = [];
  const answer = makeDesk(async (name) => {
    fetched.push(name);
    if (!Object.hasOwn(files, name)) throw new Refused(404, "Not found");
    return JSON.parse(JSON.stringify(files[name])) as unknown;
  });
  return { answer, ask: <T>(path: string) => answer(path) as Promise<T>, fetched };
}

test("a stock's prices, figures and numbers come from one file, fetched once", async () => {
  const { ask, fetched } = desk();
  const [prices, figures, numbers] = await Promise.all([ask<History>("history/OLD"), ask<Financials>("financials/OLD"), ask<CompanyNumbers>("company/OLD")]);
  assert.deepEqual([prices.bars.length, prices.bars.at(-1)!.close, prices.bars.at(-1)!.time], [730, 829, END]);
  assert.deepEqual([figures.quarters.length, figures.note], [4, null]);
  assert.deepEqual(figures.quarters.map((q) => q.end), ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"]);
  assert.deepEqual([numbers.marketValue, numbers.sharesDay], [829_000, { day: "2026-09-30", isYahoo: true }]);
  assert.deepEqual(fetched.toSorted(), ["market", "stock/OLD"]);
});

test("only a stock that has older prices says so", async () => {
  const { ask } = desk(), older = async (symbol: string) => (await ask<History>(`history/${symbol}`)).older;
  assert.deepEqual(await Promise.all(["OLD", "NEW", "ABR", "HALF", "HELD", "^GSPC", "^IXIC"].map(older)), [true, undefined, true, undefined, undefined, true, true]);
});

test("a company without figures has none, and a receipt has no market value", async () => {
  const { ask } = desk();
  assert.equal(await ask("company/NEW"), null);
  assert.match((await ask<Financials>("financials/NEW")).note!, /no figures/);
  assert.equal((await ask<CompanyNumbers>("company/ABR")).marketValue, null);
});

test("quarters and years that aren't all in the file are the server's to answer", async () => {
  const { ask } = desk();
  assert.equal(await ask("financials/ABR"), undefined);
  // Those there are can be shown meanwhile. OLD has all, and NEW has none.
  assert.deepEqual((await ask<Financials>("recent-financials/ABR")).quarters.map((q) => q.end), ["2026-03-31", "2026-06-30", "2026-09-30"]);
  assert.deepEqual([await ask("recent-financials/OLD"), await ask("recent-financials/NEW")], [undefined, undefined]);
});

test("rows, the market and the indexes", async () => {
  const { ask } = desk();
  const row = await ask<Row>("row/OLD"), index = await ask<Row>("row/^IXIC");
  assert.deepEqual([row.price, row.change, row.marketValue, row.description], [829, 1, 829_000, "Semiconductors"]);
  assert.deepEqual([index.name, index.price, index.epsChange], ["Nasdaq Composite", 799, null]);
  const late = await ask<Row>("row/^DJI");
  assert.deepEqual([late.price, late.change, late.volumeVsAverage, index.change !== null], [798, null, null, true]);
  assert.deepEqual(await ask("market"), market);
  assert.deepEqual((await ask<{ symbol: string }[]>("search?q=nasdaq")).map((s) => s.symbol), ["^IXIC"]);
});

test("the owners are in the stock's file", async () => {
  const { ask, fetched } = desk();
  assert.deepEqual(await ask("owners/OLD"), { quarters: [], largest: [] });
  assert.deepEqual(fetched, ["stock/OLD"]);
});

test("the ratings before, and why there is none", async () => {
  const { ask } = desk(), before = [{ date: "2026-12-14", rank: 80 }];
  files["stock/NEW"] = { ...stock("NEW", 30, "2026-11-20"), strengthBefore: before, unrated: "Too few quarters" };
  assert.deepEqual([await ask("rated/NEW"), await ask("rated/OLD")], [{ before, unrated: "Too few quarters" }, { before: [], unrated: null }]);
});

test("a stock that isn't in the table isn't asked for", async () => {
  const { ask, fetched } = desk();
  await ask("row/OLD");
  for (const path of ["history/NOPE", "row/NOPE", "company/NOPE"]) await assert.rejects(ask(path), (error) => error instanceof Refused && error.status === 404);
  assert.deepEqual(fetched.filter((name) => name === "stock/NOPE"), []);
});

test("a stock opened by a link is there without the table of all stocks", async () => {
  const { ask, fetched } = desk();
  const [prices, one] = await Promise.all([ask<History>("history/OLD"), ask<StockValues>("values/OLD"), ask("financials/OLD"), ask("rated/OLD"), ask("history/^GSPC")]);
  assert.deepEqual([one.asOf, one.name, one.values.price, one.values.combined, one.values.beta], [END, "OLD", 829, 91, null]);
  assert.deepEqual([prices.fetchedAt, one.updated], [`${END}T22:30:00.000Z`, `${END}T22:30:00.000Z`]);
  assert.deepEqual(fetched, ["stock/OLD", "market"]);
  // Of one that has no file, the table says whether there is such a stock.
  await assert.rejects(ask("values/NOPE"), (error) => error instanceof Refused && error.status === 404);
  assert.deepEqual(fetched, ["stock/OLD", "market", "stock/NOPE", "first"]);
});

test("of an industry group no stock's figures are asked for", () => {
  for (const path of ["row", "values", "financials"]) assert.equal(desk().answer(`${path}/^G-Semiconductors`), null);
});

test("the same stock again needs no other fetch", async () => {
  const { ask, fetched } = desk();
  for (let i = 0; i < 3; i++) await ask("history/NEW");
  assert.equal(fetched.filter((name) => name === "stock/NEW").length, 1);
});
