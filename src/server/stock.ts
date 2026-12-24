// What the page asks about one stock.
import { companyNumbers } from "../shared/company-numbers.ts";
import { companyOn, historyOn } from "../shared/as-of.ts";
import { estimated } from "../shared/eps-estimate.ts";
import { infoOf as fundInfo } from "../shared/funds.ts";
import { INDEXES, indexFigures } from "../shared/market.ts";
import { priceFigures } from "../shared/series.ts";
import { financialsOf, recentFinancials } from "../shared/ready.ts";
import { isMarked, withAdjusted } from "../shared/shown-eps.ts";
import { ratedBefore, type Rated } from "../shared/strength.ts";
import type { Bar, Company, Etf, Financials, History, Row, SymbolInfo } from "../shared/types.ts";
import { olderFigures, storedCompany } from "./companies.ts";
import { SEC } from "./config.ts";
import { cached } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { stockValues, type Ranks } from "./measures.ts";
import { untilPublished } from "./published.ts";
import { INDEX, ranks, storedIndex } from "./refresh.ts";
import { companyFinancials, companyRecord, filingState } from "./sec.ts";
import { adjustedShown } from "./shown.ts";
import { allEtfs, allSymbols } from "./symbols.ts";
import { history } from "./yahoo.ts";

export async function known(symbol: string): Promise<string> {
  if (INDEXES.some((i) => i.symbol === symbol) || (await allSymbols()).some((s) => s.symbol === symbol)) return symbol;
  throw new HttpError(404, `No US stock with the symbol ${symbol}`);
}

/** The funds; none where the exchange's list can't be had, as the stocks are there without. */
export const funds = (): Promise<Etf[]> => allEtfs().catch(() => []);

/** A stock, an index or a fund: whatever has prices. */
export async function traded(symbol: string): Promise<string> {
  const isListed = (await allSymbols()).some((s) => s.symbol === symbol);
  return !isListed && (await funds()).some((f) => f.symbol === symbol) ? symbol : known(symbol);
}

const NOT_STORED: Company = {
  symbol: "", sic: "", industry: "", quarters: [], years: [], shares: null,
  annual: { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null },
};

/** Only the quarters and years that were out by `day`. */
function figuresOn(found: Financials, stored: Company | undefined, day: string): Financials {
  const { quarters, years } = companyOn({ ...(stored ?? NOT_STORED), quarters: found.quarters, years: found.years }, day);
  return { ...found, quarters, years, missing: found.missing?.filter((m) => m.filed <= day) };
}

/** What the published data has of a company, for an app that doesn't ask SEC. */
function publishedFigures(symbol: string, { splits }: History): Financials {
  const note = untilPublished();
  if (note) return { quarters: [], years: [], note, coming: true };
  const file = { company: storedCompany(symbol, undefined, splits) ?? null, older: olderFigures(symbol, splits) };
  return financialsOf(file) ?? recentFinancials(file) ?? { quarters: [], years: [], note: "The published data has no earnings or sales for this company." };
}

/** The company's quarters and years as they are shown, with the same estimates as its stored figures; with a past `day`, as they were known then. */
export async function figures(symbol: string, prices: History, day?: string): Promise<Financials> {
  const latest = SEC ? await companyFinancials(symbol, prices.splits) : publishedFigures(symbol, prices);
  const stored = storedCompany(symbol, day, prices.splits);
  const found = day ? figuresOn(latest, stored, day) : latest;
  return withAdjusted(stored ? estimated(found, stored) : found, adjustedShown(symbol, prices.splits), day);
}

/** What a row says of the company itself. A receipt stands for some number of shares that isn't known. */
export function aboutCompany(company: Company | undefined, price: number, receipt = false): Pick<Row, "marketValue" | "description"> {
  if (!company) return {};
  return { marketValue: company.shares && !receipt ? company.shares * price : null, description: company.industry || null };
}

async function infoOf(symbol: string): Promise<Pick<SymbolInfo, "name" | "receipt" | "fund">> {
  const listed = INDEXES.find((i) => i.symbol === symbol) ?? (await allSymbols()).find((s) => s.symbol === symbol);
  if (listed) return listed;
  const fund = (await funds()).find((f) => f.symbol === symbol);
  return fund ? fundInfo(fund) : { name: symbol };
}

async function indexRow(index: Pick<Row, "symbol" | "name">, bars: Bar[], day?: string): Promise<Row> {
  const market = await history(INDEX), newest = (day ? historyOn(market, day) : market).bars.at(-1)?.time ?? "";
  return { ...index, ...indexFigures(bars, newest), epsChange: null, salesChange: null };
}

export async function row(symbol: string, day?: string): Promise<Row> {
  const all = await history(symbol), prices = day ? historyOn(all, day) : all;
  if (!prices.bars.length) throw new HttpError(404, `${symbol} wasn't traded yet`);
  const { name, receipt, fund } = await infoOf(symbol);
  if (symbol.startsWith("^")) return indexRow({ symbol, name }, prices.bars, day);
  if (fund) return { symbol, name, ...priceFigures(prices.bars), epsChange: null, salesChange: null };
  return { symbol, name, ...priceFigures(prices.bars), ...await companyRow(symbol, prices, receipt, day) };
}

async function companyRow(symbol: string, prices: History, receipt: boolean | undefined, day?: string): Promise<Omit<Row, "symbol" | "name" | keyof ReturnType<typeof priceFigures>>> {
  // The price columns still show if SEC can't be reached.
  const found = await figures(symbol, prices, day).catch(() => null);
  const last = found?.quarters.at(-1);
  return {
    epsChange: last?.epsChange ?? null, salesChange: last?.salesChange ?? null,
    ...(last?.epsFromLoss && { epsFromLoss: true }),
    ...(last?.epsEstimated && { epsEstimated: true }),
    ...(last && isMarked(last) && { epsOfficial: last.adjusted!.epsChange }),
    ...aboutCompany(storedCompany(symbol, day, prices.splits), prices.bars.at(-1)!.close, receipt),
  };
}

/** The stored company, or its figures fetched now if the pass hasn't reached it. Null if SEC has none. */
async function companyOf(symbol: string, prices: History): Promise<Company | null> {
  const stored = storedCompany(symbol, undefined, prices.splits);
  if (stored) return stored;
  if (!SEC) {
    // Without any published data, null would say that SEC has none.
    const note = untilPublished();
    if (note) throw new HttpError(404, note);
    return null;
  }
  const state = await filingState(symbol);
  if (!state) return null;
  const record = await cached(`record:5:${symbol}`, 24 * 3_600_000, async () => ({ ...await companyRecord(symbol, state.cik, prices.splits), older: undefined }));
  return estimated({ symbol, sic: state.sic, industry: state.industry, ...record }, record);
}

export async function numbers(symbol: string, day?: string) {
  const all = await history(symbol), prices = day ? historyOn(all, day) : all;
  const company = day ? storedCompany(symbol, day, prices.splits) : await companyOf(symbol, prices);
  if (!company) return null;
  const receipt = (await allSymbols()).find((s) => s.symbol === symbol)?.receipt ?? false;
  // Only beta needs the S&P 500.
  const index = await history(INDEX).then((h) => h.bars, () => []);
  return companyNumbers(withAdjusted(company, adjustedShown(symbol, prices.splits), day), prices, index, receipt, day ? Date.parse(day) : undefined);
}

export const ratedOf = (symbol: string, { prices, grades }: Ranks): Rated =>
  ({ before: ratedBefore(prices?.prior ?? [], symbol), unrated: grades?.unrated[symbol] ?? null });

export async function measured(symbol: string) {
  return stockValues(symbol, ranks(), async () => {
    const prices = await history(symbol);
    return {
      info: (await allSymbols()).find((s) => s.symbol === symbol) ?? { symbol, name: symbol, exchange: "" },
      history: prices,
      // The price measures still show if SEC can't be reached.
      company: await companyOf(symbol, prices).catch(() => null),
      index: await storedIndex(false).catch(() => []),
    };
  });
}
