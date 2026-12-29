// Exchange-traded funds: found beside the stocks, their prices asked for when somebody looks, and nothing else of them.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { shortTable } from "../src/shared/files.ts";
import { infoOf, searchAll } from "../src/shared/funds.ts";
import type { Bar, History, Row, SymbolInfo } from "../src/shared/types.ts";
import { makeDesk } from "../src/web/desk.ts";
import { fundPrices, sessionOf } from "../src/web/funds.ts";
import { Refused } from "../src/web/own.ts";

const END = "2026-12-21", DAY = 86_400_000, NIGHT = "2026-12-21-2230";
const bars: Bar[] = Array.from({ length: 730 }, (_, i) => {
  const close = 100 + i;
  return { time: new Date(Date.parse(END) - (729 - i) * DAY).toISOString().slice(0, 10), open: close, high: close + 1, low: close - 1, close, volume: 1000 };
});
const spy: History = { symbol: "SPY", bars, splits: [], firstTradeDate: "1993-01-29", fetchedAt: `${END}T23:00:00.000Z` };

const symbols = ["AAPL", "SPGI"], blank = symbols.map(() => null);
const etfs = { symbols: ["SPY", "VXX"], names: ["State Street SPDR S&P 500 ETF Trust", "iPath Series B S&P 500 VIX Short-Term Futures ETN"], exchanges: ["NYSE Arca", "Cboe"] };
const files: Record<string, unknown> = {
  first: shortTable({ asOf: END, updated: `${END}T22:30:00.000Z`, symbols, names: ["Apple Inc.", "S&P Global Inc."], columns: {
    priceDay: symbols.map(() => END), price: [280, 500], change: blank, volumeVsAverage: blank, offHigh: blank, epsChange0: blank, salesChange0: blank, marketValue: blank, description: blank,
    partial: blank, epsEstimated: blank, avgVolume: blank, "changeOver:12:m": blank, "vsAverage:50:d": blank, "vsAverage:200:d": blank, exchange: ["Nasdaq", "NYSE"],
  } }),
  etfs,
};

const kept = new Map<string, string>();
let asked: string[] = [];
Object.assign(globalThis, {
  localStorage: { getItem: () => NIGHT },
  caches: { open: async () => ({
    match: async (address: string) => (kept.has(address) ? new Response(kept.get(address)) : undefined),
    put: async (address: string, response: Response) => void kept.set(address, await response.text()),
  }) },
  fetch: async (address: string) => {
    asked.push(address);
    return Response.json(spy);
  },
});
beforeEach(() => {
  kept.clear();
  asked = [];
});

function desk(night: Record<string, unknown> = files) {
  const fetched: string[] = [];
  const answer = makeDesk(async (name) => {
    fetched.push(name);
    if (night[name] instanceof Error) throw night[name];
    if (!Object.hasOwn(night, name)) throw new Refused(404, "Not found");
    return JSON.parse(JSON.stringify(await night[name])) as unknown;
  });
  return { ask: <T>(path: string, payload?: unknown) => answer(path, payload) as Promise<T>, fetched };
}
const found = async (ask: ReturnType<typeof desk>["ask"], text: string) => (await ask<SymbolInfo[]>(`search?q=${encodeURIComponent(text)}`)).map((s) => [s.symbol, s.fund]);

test("the search finds funds by symbol and name, and says what they are", async () => {
  const { ask } = desk();
  assert.deepEqual(await found(ask, "spy"), [["SPY", "ETF"]]);
  assert.deepEqual(await found(ask, "vix"), [["VXX", "ETN"]]);
  assert.deepEqual((await found(ask, "s&p"))[0]![0], "SPGI", "a company first, where both fit alike");
  assert.deepEqual(asked, [], "no prices are asked for to find one");
});

test("without a list of the funds the stocks are still found, however it's missing", async () => {
  for (const night of [{ first: files.first }, { ...files, etfs: new Error("The server didn't answer") }, { ...files, etfs: new Refused(500, "No list") }]) {
    const { ask } = desk(night);
    assert.deepEqual(await found(ask, "apple"), [["AAPL", undefined]]);
    assert.deepEqual(await found(ask, "spy"), []);
    await assert.rejects(ask("history/SPY"), (error) => error instanceof Refused && error.status === 404);
  }
});

test("a list of the funds that is slow holds up no stock, and the funds are there once it is", async () => {
  const { promise, resolve } = Promise.withResolvers<typeof etfs>(), { ask } = desk({ ...files, etfs: promise });
  const names = async () => (await found(ask, "s&p")).map(([symbol]) => symbol);
  assert.deepEqual(await names(), ["SPGI", "^GSPC"]);
  const waits = found(ask, "spy");
  resolve(etfs);
  assert.deepEqual(await waits, [["SPY", "ETF"]], "with no stock of that name it is waited for");
  assert.ok((await names()).includes("SPY"));
});

test("a night without the list is asked for it once, and one that didn't answer again", async () => {
  const count = async (night: Record<string, unknown>) => {
    const { ask, fetched } = desk(night);
    for (const letter of ["a", "ap", "app"]) await found(ask, letter);
    return fetched.filter((name) => name === "etfs").length;
  };
  assert.deepEqual([await count({ first: files.first }), await count({ ...files, etfs: new Error("no connection") })], [1, 3]);
});

test("a stock's name is looked up without the funds", async () => {
  const { ask, fetched } = desk();
  assert.equal((await ask<SymbolInfo[]>("search?q=AAPL&one=1"))[0]!.name, "Apple Inc.");
  assert.ok(!fetched.includes("etfs"));
  assert.equal((await ask<SymbolInfo[]>("search?q=SPY&one=1"))[0]!.fund, "ETF");
});

test("a fund opens with two years, says that there are older ones, and has a row by its price", async () => {
  const { ask } = desk(), prices = await ask<History>("history/SPY");
  assert.deepEqual([prices.bars.length, prices.older], [730, true]);
  assert.deepEqual(asked, ["/api/history/SPY?recent=1"]);
  const row = await ask<Row & { values: Record<string, unknown> }>("row/SPY");
  assert.deepEqual([row.name, row.price, row.epsChange, row.salesChange, row.values.avgVolume], [etfs.names[0], 829, null, null, 1000]);
  assert.ok(row.yearChange! > 0 && !("strength12" in row.values) && !("combined" in row.values));
  const quotes = await ask<Record<string, unknown>>("alert-quotes?symbol=SPY&symbol=NOPE");
  assert.deepEqual(quotes, { SPY: { fetchedAt: Date.parse(spy.fetchedAt), date: END, price: 829, sma50: 804.5, sma200: 729.5 }, NOPE: null });
});

test("nothing that is of companies is there for a fund, and it's no stock to be fetched ahead", async () => {
  const { ask } = desk();
  for (const path of ["values/SPY", "financials/SPY", "company/SPY", "owners/SPY", "rated/SPY"]) await assert.rejects(ask(path), (error) => error instanceof Refused && error.status === 404, path);
  assert.deepEqual(await ask("stocks", ["AAPL", "SPY", "NOPE"]), ["AAPL"]);
  assert.deepEqual(asked, []);
});

test("a symbol that no list has is told apart from one that can't be looked up now", async () => {
  const isUnlisted = (night: Record<string, unknown>, symbol: string) => desk(night).ask(`row/${symbol}`).then(() => null, (error: Refused) => error.isUnlisted);
  const slow = { ...files, etfs: new Error("no connection") };
  assert.deepEqual([await isUnlisted(files, "GONE"), await isUnlisted(slow, "GONE"), await isUnlisted(slow, "SPY"), await isUnlisted(files, "^NOPE")], [true, false, false, false]);
  await assert.rejects(desk().ask("history/GONE"), /^Error: GONE isn't in the list of stocks: it may be new, or have another symbol now$/);
  const some = ["AAPL", "SPY", "GONE", "^GSPC"];
  assert.deepEqual([await desk().ask("unlisted", some), await desk(slow).ask("unlisted", some)], [["GONE"], []]);
});

test("its prices are kept until trading opens or closes", async () => {
  const at = Date.parse(spy.fetchedAt), evening = at + 3_600_000;
  await fundPrices("SPY", at);
  await new Promise((done) => setTimeout(done, 10));
  await fundPrices("SPY", evening);
  await fundPrices("SPY", Date.parse("2026-12-22T14:00:00Z"));
  assert.equal(asked.length, 1);
  await fundPrices("SPY", Date.parse("2026-12-22T14:31:00Z"));
  assert.equal(asked.length, 2, "a split comes with the open");
  assert.deepEqual([...kept.keys()], [`/n/${NIGHT}/fund/SPY`], "beside the night's files, so that they go with them");
  const times = ["2026-12-22T15:00:00Z", "2026-12-22T21:05:00Z", "2026-12-22T21:25:00Z", "2026-12-23T03:00:00Z"].map((time) => sessionOf(Date.parse(time)));
  assert.deepEqual([new Set(times).size, times[2] === times[3]], [3, true]);
});

test("a fund's line stays free among many companies, and what is traded most comes first", () => {
  const stocks = Array.from({ length: 30 }, (_, i): SymbolInfo => ({ symbol: `G${String.fromCharCode(65 + i % 26)}${i}`, name: `Gold ${i} Corp`, exchange: "NYSE" }));
  const funds = [["AAAU", "Goldman Sachs Physical Gold ETF"], ["GLD", "SPDR Gold Shares"], ["IAU", "iShares Gold Trust"], ["QQQ", "Invesco QQQ Trust, Series 1"]].map(([symbol, name]) => infoOf({ symbol: symbol!, name: name!, exchange: "" }));
  const both = searchAll(stocks, funds, "gold");
  assert.deepEqual([both.length, both.filter((s) => s.fund).map((s) => s.symbol)], [12, ["GLD", "IAU", "AAAU"]]);
  assert.deepEqual(searchAll(stocks, funds, "nasdaq 100").map((s) => s.symbol), ["QQQ"]);
});
