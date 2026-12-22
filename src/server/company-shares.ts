// The stocks that all others are rated against, from the symbol list and the stored companies.
import { db } from "./db.ts";
import { allSymbols } from "./symbols.ts";
import { isCompanyShare, isOtherShare } from "../shared/company-shares.ts";

export async function companyShares(): Promise<Set<string>> {
  const rows = db.prepare("SELECT symbol, json_extract(data, '$.sic') AS sic FROM companies WHERE data IS NOT NULL").all();
  const sics = new Map(rows.map((row) => [String(row.symbol), String(row.sic ?? "")]));
  const symbols = await allSymbols(), listed = new Set(symbols.map((s) => s.symbol));
  return new Set(symbols.filter((s) => !isOtherShare(s.symbol, listed) && isCompanyShare(s, sics.get(s.symbol))).map((s) => s.symbol));
}
