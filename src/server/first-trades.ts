// The first day of trading of stocks whose stored prices are from before it was kept. It comes with every
// download of prices, but a day may pass until the next, and here one request serves twenty stocks.
import { db } from "./db.ts";
// Makes the table.
import "./bulk.ts";
import { HttpError, politeClient } from "./fetch.ts";
import { yahooName } from "./yahoo.ts";

/** As many as Yahoo takes at once. */
const BATCH = 20;
const get = politeClient(400);

interface Spark {
  spark: { result: { symbol: string; response: { meta: { firstTradeDate?: number | null; exchangeTimezoneName: string } }[] }[] | null };
}

/** The first trading days in an answer, by Yahoo's names; none for a stock it has no day for. */
export function firstDays({ spark }: Spark): Map<string, string> {
  return new Map((spark.result ?? []).flatMap(({ symbol, response }) => {
    const { firstTradeDate, exchangeTimezoneName: timeZone } = response[0]?.meta ?? {};
    return firstTradeDate == null ? [] : [[symbol, new Intl.DateTimeFormat("en-CA", { timeZone }).format(firstTradeDate * 1000)] as const];
  }));
}

type Ask = (url: string) => Promise<Response>;

/** The first trading days of up to `BATCH` stocks, by their symbols; none for a stock Yahoo has no day for. */
async function askDays(symbols: readonly string[], ask: Ask): Promise<Map<string, string>> {
  const names = symbols.map((s) => encodeURIComponent(yahooName(s)));
  // It answers 404 where it knows none of them.
  const answer = await ask(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${names.join(",")}&range=1d&interval=1d`)
    .catch((error: unknown) => { if (error instanceof HttpError && error.status === 404) return null; throw error; });
  const days: ReadonlyMap<string, string> = answer ? firstDays((await answer.json()) as Spark) : new Map();
  return new Map(symbols.flatMap((s) => { const day = days.get(yahooName(s)); return day ? [[s, day] as const] : []; }));
}

/** The first trading days of `symbols`, batch after batch, whether or not their prices are stored. */
export async function* firstTrades(symbols: readonly string[], ask: Ask = get): AsyncGenerator<{ asked: readonly string[]; days: ReadonlyMap<string, string> }> {
  for (let i = 0; i < symbols.length; i += BATCH) {
    const asked = symbols.slice(i, i + BATCH);
    yield { asked, days: await askDays(asked, ask) };
  }
}

/** How many days it filled in. Where Yahoo has none, that is kept as "", so that it isn't asked for again. */
export async function fillFirstTrades(ask: Ask = get): Promise<number> {
  const due = db.prepare("SELECT symbol FROM prices WHERE bars IS NOT NULL AND first_trade IS NULL ORDER BY symbol").all().map((r) => String(r.symbol));
  const keep = db.prepare("UPDATE prices SET first_trade = ? WHERE symbol = ? AND first_trade IS NULL");
  let filled = 0;
  for await (const { asked, days } of firstTrades(due, ask)) {
    for (const symbol of asked) keep.run(days.get(symbol) ?? "", symbol);
    filled += days.size;
  }
  if (due.length) console.log(`First trading days: filled in for ${filled} of ${due.length} stocks that had none.`);
  return filled;
}
