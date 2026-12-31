// The /api addresses that can also be asked as of a past day, with ?day=YYYY-MM-DD.
import { historyOn } from "../shared/as-of.ts";
import { HttpError } from "./fetch.ts";
import { pastValues, screenStocks, values } from "./measures.ts";
import { past, pastDay, reportOn } from "./past.ts";
import { priceStatus } from "./refresh.ts";
import { market } from "./reports.ts";
import { figures, known, numbers, ratedOf, row, traded } from "./stock.ts";
import { history } from "./yahoo.ts";

interface Asked {
  name: string;
  arg?: string;
  day: string;
  body: () => Promise<unknown>;
}

/** Addresses by themselves: /api/NAME. */
const GENERAL: Record<string, (day: string, body: Asked["body"]) => unknown> = {
  /** Which session a day stands for, and those beside it. */
  past: pastDay,
  ratings: async (day) => (await past(day)).ranks.prices,
  screen: async (day, body) => {
    const { ranks, measured } = await past(day);
    return screenStocks(await body(), ranks, measured);
  },
  values: async (day, body) => {
    const { ranks, measured } = await past(day);
    return values(await body(), ranks, measured);
  },
  market: async (day) => {
    const all = market(await priceStatus());
    return { ...all, days: all.days.filter((d) => d.date <= day) };
  },
};

/** Addresses about a stock: /api/NAME/SYMBOL. */
const OF_STOCK: Record<string, (symbol: string, day: string) => unknown> = {
  row,
  company: numbers,
  history: async (symbol, day) => historyOn(await history(symbol), day),
  financials: async (symbol, day) => figures(symbol, await history(symbol), day),
  // Why a company had no rating then isn't kept.
  rated: async (symbol, day) => ratedOf(symbol, { ...(await past(day)).ranks, grades: null }),
  values: async (symbol, day) => {
    const { ranks, measured } = await past(day);
    const found = pastValues(symbol, ranks, measured);
    if (!found) throw new HttpError(404, `There are no stored prices of ${symbol} by ${day}`);
    return found;
  },
};

export async function onPastDay({ name, arg, day, body }: Asked): Promise<unknown> {
  // Also checks that it's a day that can be shown.
  const session = await pastDay(day);
  if (name === "reports" && arg) return reportOn(arg, session.day);
  const table = arg ? OF_STOCK : GENERAL;
  if (!Object.hasOwn(table, name)) throw new HttpError(400, "This can't be shown as of a past day");
  return arg ? OF_STOCK[name]!(await (["row", "history"].includes(name) ? traded : known)(arg), session.day) : GENERAL[name]!(session.day, body);
}
