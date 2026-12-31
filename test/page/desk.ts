// The whole app on made-up stocks, for the tests of the page: the real server and its data folder, and nothing from outside.
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { execFileSync } from "node:child_process";
import { isSession } from "../../src/shared/calendar.ts";
import { INDEXES } from "../../src/shared/market.ts";
import type { Bar, History, SymbolInfo } from "../../src/shared/types.ts";

const { db } = await import("../../src/server/db.ts");
const { download } = await import("../../src/server/bulk.ts");
const { downloadCompanies } = await import("../../src/server/companies.ts");
const { rank } = await import("../../src/server/refresh.ts");
const { companyRecord, filingState } = await import("../../src/server/sec.ts");
const { safeFor } = await import("../../src/server/gate.ts");
const { makeServer } = await import("../../src/server/server.ts");
const { STARTER, readLists, setMember } = await import("../../src/server/watchlists.ts");

const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const NAMES = ["Short Co.", "A Company With a Name as Long as They Come Holdings Corporation", "Middle Industries Inc."];
export const STOCKS: SymbolInfo[] = STARTER.map((symbol, i) => ({ symbol, name: `${symbol} ${NAMES[i % NAMES.length]}`, exchange: "NYSE" }));

/** Sessions up to yesterday, so that no day is still trading. */
function days(count: number): string[] {
  const found: string[] = [];
  for (let time = Date.now() - DAY; found.length < count; time -= DAY) if (isSession(iso(time))) found.unshift(iso(time));
  return found;
}

/** Prices that go up and down, each stock at a height and a pace of its own. */
function historyOf(symbol: string, i: number): History {
  const bars = days(505).map((time, n): Bar => {
    const close = Number((10 * 3 ** (i % 6) * (1 + 0.3 * Math.sin(n / (20 + i))) * (1 + (n * (i - 4)) / 5000)).toFixed(2));
    return { time, open: close, high: close * 1.02, low: close * 0.98, close, volume: 1_000_000 + 1000 * ((n * 7919) % 500) };
  });
  return { symbol, bars, splits: [], dividends: [], firstTradeDate: "2001-02-05", fetchedAt: new Date().toISOString() };
}

/** Only its last so many days. */
const lasting = (history: History, count?: number): History => (count ? { ...history, bars: history.bars.slice(-count), firstTradeDate: history.bars.at(-count)!.time } : history);

/** An exchange-traded fund, which nobody has downloaded beforehand. */
export const FUND = { symbol: "SPY", name: "State Street SPDR S&P 500 ETF Trust", exchange: "NYSE Arca" };

/** Its earnings came out of a loss, so that changes from one are on the page. */
export const FROM_LOSS = STOCKS[3]!.symbol;

/** Four years of quarters, reported 30 days after each ends. */
function factsOf(i: number) {
  const ends = Array.from({ length: 48 }, (_, back) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - back, 0)))
    .filter((end) => end.getUTCMonth() % 3 === 2 && end.getTime() < Date.now() - 45 * DAY).slice(0, 15).reverse();
  const fact = (end: Date, months: number, val: number) => ({
    start: iso(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1 - months, 1)), end: iso(end.getTime()), val, filed: iso(end.getTime() + 30 * DAY), accn: `${i}-${iso(end.getTime())}`, form: end.getUTCMonth() === 11 ? "10-K" : "10-Q",
  });
  const of = (at: number, less = 0) => {
    const quarters = ends.map((end, n) => Number((at * (1 + n / 10) - less).toFixed(2)));
    const years = ends.flatMap((end, n) => (end.getUTCMonth() === 11 && n >= 3 ? [fact(end, 12, Number(quarters.slice(n - 3, n + 1).reduce((a, b) => a + b).toFixed(2)))] : []));
    return [...ends.map((end, n) => fact(end, 3, quarters[n]!)), ...years];
  };
  const facts = { "us-gaap": {
    EarningsPerShareDiluted: { units: { "USD/shares": of(0.2 + i / 10, STOCKS[i]?.symbol === FROM_LOSS ? 1.05 : 0) } },
    Revenues: { units: { USD: of(1e8 * (i + 1)) } }, NetIncomeLoss: { units: { USD: of(1e7 * (i + 1)) } },
  }, dei: { EntityCommonStockSharesOutstanding: { units: { shares: [fact(ends.at(-1)!, 3, 5e7 * (i + 1))] } } } };
  return { facts: { facts }, announcements: ends.map((end) => iso(end.getTime() + 25 * DAY)) };
}

/** Kept as if just fetched, and good for as long as the tests run. */
const keep = (key: string, value: unknown) =>
  db.prepare("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)").run(key, JSON.stringify(value), Date.now() + DAY);

const outside: string[] = [];
const own = globalThis.fetch;
/** Whatever isn't this computer is out of reach, and noted. */
globalThis.fetch = async (input, init) => {
  const { hostname, href } = new URL(input instanceof Request ? input.url : input);
  if (hostname === "127.0.0.1") return own(input, init);
  outside.push(href);
  throw new Error(`No ${hostname} in the tests`);
};

/** Fills the data folder, works out all ratings and starts the server. `asked` are the addresses outside it wanted. With `files` it has all that a night's set of ready-made files needs, and sends the headers it has online. */
export async function openDesk(extra: SymbolInfo[] = [], { files = false, unlisted = [] as SymbolInfo[], lengths = {} as Record<string, number> } = {}): Promise<{ site: string; asked: readonly string[]; close: () => void }> {
  execFileSync(process.execPath, ["scripts/build.ts"], { stdio: ["ignore", "ignore", "inherit"] });
  const stocks = [...STOCKS, ...extra, ...unlisted];
  const symbols = stocks.map((s) => s.symbol), histories = new Map(symbols.map((s, i) => [s, lasting(historyOf(s, i), lengths[s])]));
  keep("symbols:3", stocks);
  keep("etfs:1", [FUND]);
  keep(`history:2:${FUND.symbol}`, { ...historyOf(FUND.symbol, 4), firstTradeDate: "1993-01-29" });
  const list = readLists(db, 0)[0]!;
  for (const { symbol } of extra) setMember(db, 0, list.id, symbol, true);
  for (const { symbol } of files ? INDEXES : INDEXES.slice(0, 1)) keep(`history:2:${symbol}`, historyOf(symbol, 5));
  for (const [i, symbol] of symbols.entries()) {
    const { facts, announcements } = factsOf(i), cik = i + 1;
    keep(`history:2:${symbol}`, histories.get(symbol));
    keep(`cik:2:${symbol}`, cik);
    keep(`facts:${cik}`, facts);
    keep(`news:${symbol}`, []);
    keep(`submissions:8:${cik}`, { name: symbol, tickers: [symbol], sic: String(3570 + (i % 2)), industry: "Computers", announcements, reports: [], interims: [], older: [], succeeded: null, ceased: null });
  }
  await download(symbols, async (symbol) => histories.get(symbol)!);
  globalThis.fetch = async (input) => new Response(JSON.stringify(factsOf(Number(/CIK0*(\d+)/.exec(String(input))?.[1]) - 1).facts));
  await downloadCompanies(symbols, { source: { oldSplits: async () => [], state: filingState, record: companyRecord }, each: 0 });
  globalThis.fetch = blocked;
  await rank();
  const server: Server = makeServer(null, "127.0.0.1");
  // As where people sign in.
  if (files) server.prependListener("request", (req, res) => { for (const [name, value] of Object.entries(safeFor(req.url!))) res.setHeader(name, value); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    site: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, asked: outside,
    close: () => { server.closeAllConnections(); server.close(); },
  };
}
const blocked = globalThis.fetch;
