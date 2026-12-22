import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { quote } from "../shared/alerts.ts";

/** Read just the requested symbols from the bulk cache, without fetching additional histories. */
export function alertQuotes(symbols: string[]) {
  if (symbols.length > 100) throw new HttpError(400, "Choose at most 100 symbols");
  const lookup = db.prepare("SELECT bars FROM prices WHERE symbol = ? AND outcome = 'ok'");
  return Object.fromEntries([...new Set(symbols)].map(symbol => {
    const bars = lookup.get(symbol)?.bars;
    return [symbol, bars ? quote(JSON.parse(String(bars))) : null];
  }));
}
