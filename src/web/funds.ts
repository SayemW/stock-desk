// Exchange-traded funds and notes: no night has their prices, so they're asked for when somebody looks at one.
import { quote } from "../shared/alerts.ts";
import { historyOn } from "../shared/as-of.ts";
import { isOpen, lastClosedSession } from "../shared/calendar.ts";
import { fundsIn, searchAll } from "../shared/funds.ts";
import { pack, priceValues } from "../shared/measures.ts";
import { priceFigures } from "../shared/series.ts";
import type { History, Row, SymbolInfo } from "../shared/types.ts";
import { answered, reach } from "./answer.ts";
import { areNear, store } from "./files.ts";
import type { Nightly } from "./night.ts";
import { Refused } from "./own.ts";
import { NIGHT } from "./place.ts";

/** Minutes after the close by which the day's volume is whole. */
const SETTLE = 10;
/** Changes with each open and close. Until then what was fetched stays good, as the day so far comes with the live price; a split comes with an open. */
export const sessionOf = (now: number) => `${lastClosedSession(now, SETTLE)} ${isOpen(now)}`;

/** Two years of a fund's days. They're kept beside the night's files, and go with those. */
export async function fundPrices(symbol: string, now = Date.now()): Promise<History> {
  // One's own computer has them in its own store.
  const night = areNear() ? null : localStorage.getItem(NIGHT), files = night === null ? null : await store();
  const address = `/n/${night}/fund/${encodeURIComponent(symbol)}`, held = await (await files?.match(address))?.json() as History | undefined;
  if (held && sessionOf(Date.parse(held.fetchedAt)) === sessionOf(now)) return held;
  const found = await answered<History>(await reach(`/api/history/${encodeURIComponent(symbol)}?recent=1`));
  // Another night has come meanwhile: nothing of this one may be left over.
  if (localStorage.getItem(NIGHT) === night) files?.put(address, new Response(JSON.stringify(found))).catch(() => {});
  return found;
}

/** So many ms may a stock that's there already wait for the list of the funds. */
const PATIENCE = 300;

/** Stocks and funds by what's typed; the stocks alone where the list of funds is missing or slow. */
export async function findAll(night: Nightly, stocks: readonly SymbolInfo[], text: string): Promise<SymbolInfo[]> {
  const asked = night.etfs(), alone = searchAll(stocks, [], text);
  // With no stock to show it may take its time.
  const file = await (alone.length ? Promise.race([asked, new Promise<null>((done) => { setTimeout(done, PATIENCE, null); })]) : asked);
  return file ? searchAll(stocks, fundsIn(file), text) : alone;
}

/** Only of today: on a past day it may not have been traded yet. An index stands in no list. */
function unlisted(symbol: string): Refused {
  return Object.assign(new Refused(404, `${symbol} isn't in the list of stocks: it may be new, or have another symbol now`), { isUnlisted: true });
}

/** Those of the symbols that no list has; none where the list of the funds can't be had. */
export async function unlistedOf(night: Nightly, symbols: readonly string[]): Promise<string[]> {
  const [{ symbols: stocks }, file] = await Promise.all([night.table(), night.etfs()]);
  return file ? symbols.filter((s) => !s.startsWith("^") && !stocks.includes(s) && !file.symbols.includes(s)) : [];
}

/** What the night's files don't have of a stock may be a fund. If it's none either, `error` says why there's nothing. */
export async function fundOf(night: Nightly, symbol: string, error: unknown = new Refused(404, `There are no prices of ${symbol}`)) {
  const file = error instanceof Refused && error.status === 404 ? await night.etfs() : null;
  const about = file && fundsIn(file).find((one) => one.symbol === symbol);
  const { day } = night;
  if (!about) throw file && day === null && !symbol.startsWith("^") ? unlisted(symbol) : error;
  const all = await fundPrices(symbol), prices = day === null ? all : historyOn(all, day);
  if (!prices.bars.length) throw new Refused(404, `${symbol} wasn't traded yet`);
  return {
    prices,
    /** For a list. What goes by the price alone is worked out here, as no night has it; the rest stays blank. */
    row: () => ({ symbol, name: about.name, ...priceFigures(prices.bars), epsChange: null, salesChange: null, values: priceValues(pack(prices.bars), new Map()) }) satisfies Row & { values: unknown },
    /** For an alert. */
    quote: () => quote(prices.bars, Date.parse(prices.fetchedAt)),
  };
}
