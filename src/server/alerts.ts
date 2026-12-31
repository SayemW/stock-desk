import { sureBars } from "./bulk.ts";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { quote } from "../shared/alerts.ts";
import type { Bar } from "../shared/types.ts";

/** Read just the requested symbols from the bulk cache, without fetching additional histories. */
export function alertQuotes(symbols: string[]) {
  if (symbols.length > 100) throw new HttpError(400, "Choose at most 100 symbols");
  const lookup = db.prepare("SELECT bars, fetched_at FROM prices WHERE symbol = ? AND outcome = 'ok'");
  return Object.fromEntries([...new Set(symbols)].map(symbol => {
    const row = lookup.get(symbol);
    return [symbol, row?.bars ? quote(sureBars(JSON.parse(String(row.bars)) as Bar[]), Number(row.fetched_at)) : null];
  }));
}
