// What the strength ratings need to know of each stock, from the symbol list and the stored companies.
import { db } from "./db.ts";
import { yahooShares } from "./share-counts.ts";
import { allSymbols } from "./symbols.ts";
import { isBlankCheck, isCompanyShare, isOtherShare, type Listed } from "../shared/company-shares.ts";

export async function listed(): Promise<Listed> {
  const rows = db.prepare("SELECT symbol, json_extract(data, '$.sic') AS sic, json_extract(data, '$.shares') AS shares FROM companies WHERE data IS NOT NULL").all();
  const sics = new Map(rows.map((row) => [String(row.symbol), String(row.sic ?? "")]));
  const counts = new Map(rows.map((row) => [String(row.symbol), Number(row.shares ?? 0)]));
  const stocks = await allSymbols(), symbols = new Set(stocks.map((s) => s.symbol));
  const those = (test: (s: (typeof stocks)[number], sic: string | undefined) => boolean) =>
    new Set(stocks.filter((s) => test(s, sics.get(s.symbol))).map((s) => s.symbol));
  return {
    companies: those((s, sic) => !isOtherShare(s.symbol, symbols) && isCompanyShare(s, sic)),
    blankChecks: those((s, sic) => isBlankCheck(s.name, sic)),
    // A receipt stands for some number of shares that we don't know.
    outstanding: new Map(stocks.flatMap(({ symbol, receipt }) => {
      const shares = receipt ? null : counts.get(symbol) || yahooShares(symbol);
      return shares ? [[symbol, shares] as const] : [];
    })),
  };
}
