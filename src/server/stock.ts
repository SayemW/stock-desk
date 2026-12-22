// What the page asks about one stock.
import { companyNumbers } from "../shared/company-numbers.ts";
import { countsOf, estimated, withEstimates } from "../shared/eps-estimate.ts";
import { INDEXES } from "../shared/market.ts";
import { priceFigures } from "../shared/series.ts";
import type { Company, Financials, History, Row } from "../shared/types.ts";
import { allCompanies } from "./companies.ts";
import { cached } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { stockValues } from "./measures.ts";
import { INDEX, ranks, storedIndex } from "./refresh.ts";
import { companyFinancials, companyRecord, filingState } from "./sec.ts";
import { allSymbols } from "./symbols.ts";
import { history } from "./yahoo.ts";

export async function known(symbol: string): Promise<string> {
  if (INDEXES.some((i) => i.symbol === symbol) || (await allSymbols()).some((s) => s.symbol === symbol)) return symbol;
  throw new HttpError(404, `No US stock with the symbol ${symbol}`);
}

/** The company's quarters and years, with the same estimates as its stored figures. */
export async function figures(symbol: string, prices: History): Promise<Financials> {
  const found = await companyFinancials(symbol, prices.splits);
  const [stored] = allCompanies([symbol]);
  return stored ? { ...found, quarters: withEstimates(found.quarters, countsOf(stored)) } : found;
}

export async function row(symbol: string): Promise<Row> {
  const prices = await history(symbol);
  const name = INDEXES.find((i) => i.symbol === symbol)?.name ?? (await allSymbols()).find((s) => s.symbol === symbol)?.name ?? symbol;
  // The price columns still show if SEC can't be reached.
  const found = INDEXES.some((i) => i.symbol === symbol) ? null : await figures(symbol, prices).catch(() => null);
  const last = found?.quarters.at(-1);
  return {
    symbol, name, ...priceFigures(prices.bars), epsChange: last?.epsChange ?? null, salesChange: last?.salesChange ?? null,
    ...(last?.epsEstimated && { epsEstimated: true }),
  };
}

/** The stored company, or its figures fetched now if the pass hasn't reached it. Null if SEC has none. */
async function companyOf(symbol: string, prices: History): Promise<Company | null> {
  const [stored] = allCompanies([symbol]);
  if (stored) return stored;
  const state = await filingState(symbol);
  if (!state) return null;
  const record = await cached(`record:3:${symbol}`, 24 * 3_600_000, () => companyRecord(symbol, state.cik, prices.splits));
  return estimated({ symbol, sic: state.sic, industry: state.industry, ...record });
}

export async function numbers(symbol: string) {
  const prices = await history(symbol);
  const company = await companyOf(symbol, prices);
  if (!company) return null;
  const receipt = (await allSymbols()).find((s) => s.symbol === symbol)?.receipt ?? false;
  // Only beta needs the S&P 500.
  const index = await history(INDEX).then((h) => h.bars, () => []);
  return companyNumbers(company, prices, index, receipt);
}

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
