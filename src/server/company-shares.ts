// What the strength ratings need to know of each stock, from the symbol list and the stored companies.
import { db } from "./db.ts";
import { yahooShares } from "./share-counts.ts";
import { allSymbols } from "./symbols.ts";
import { isBlankCheck, isCompanyShare, isOtherShare, type Listed } from "../shared/company-shares.ts";
import type { Company, SymbolInfo } from "../shared/types.ts";

const firstDays = () => new Map(db.prepare("SELECT symbol, first_trade FROM prices WHERE first_trade IS NOT NULL").all().map((r) => [String(r.symbol), String(r.first_trade)]));

/** The blank-check companies among the listed stocks. */
export const blankChecksOf = (stocks: readonly SymbolInfo[], stored: ReadonlyMap<string, Company>): Set<string> =>
  new Set(stocks.filter((s) => isBlankCheck(s.name, stored.get(s.symbol)?.sic)).map((s) => s.symbol));

/** With `companies` as of a past `day`, the share counts are of then too. */
export async function listed(companies: Iterable<Company>, day?: string): Promise<Listed> {
  const stored = new Map(Array.from(companies, (c) => [c.symbol, c]));
  const stocks = await allSymbols(), symbols = new Set(stocks.map((s) => s.symbol));
  const those = (test: (s: (typeof stocks)[number], sic: string | undefined) => boolean) =>
    new Set(stocks.filter((s) => test(s, stored.get(s.symbol)?.sic)).map((s) => s.symbol));
  return {
    companies: those((s, sic) => !isOtherShare(s.symbol, symbols) && isCompanyShare(s, sic)),
    blankChecks: blankChecksOf(stocks, stored),
    // A receipt stands for some number of shares that we don't know.
    outstanding: new Map(stocks.flatMap(({ symbol, receipt }) => {
      const shares = receipt ? null : stored.get(symbol)?.shares || yahooShares(symbol, day);
      return shares ? [[symbol, shares] as const] : [];
    })),
    begun: firstDays(),
  };
}
