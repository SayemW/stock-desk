// Checks the alerts a page sends against prices of right now. The page keeps them, and asks once a minute.
import { bulkSplits } from "./bulk.ts";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { intraday } from "./intraday.ts";
import { yahooNow } from "./patient.ts";
import { yahooName } from "./yahoo.ts";
import { checkAlerts, type Known, type Source, type Watched } from "../shared/alert-check.ts";
import type { CheckAnswer } from "../shared/alerts.ts";
import { newYork } from "../shared/calendar.ts";
import { readSpark, sparkUrl, type SparkAnswer, type SparkDay } from "../shared/spark.ts";
import type { Bar } from "../shared/types.ts";

const MOST = 100;

/** What the days before today say; `today`'s own bar may be there already. */
export function knownFrom(bars: readonly Bar[], splits: Known["splits"], today: string): Known | null {
  const before = bars.filter((b) => b.time < today), last = before.at(-1);
  if (!last) return null;
  const mean = (n: number) => (before.length < n ? null : before.slice(-n).reduce((sum, b) => sum + b.close, 0) / n);
  return { day: last.time, close: last.close, mean49: mean(49), mean199: mean(199), splits };
}

function known(symbol: string): Known | null {
  const row = db.prepare("SELECT bars FROM prices WHERE symbol = ? AND bars IS NOT NULL").get(symbol);
  return row ? knownFrom(JSON.parse(String(row.bars)) as Bar[], bulkSplits(symbol), newYork(Date.now()).day) : null;
}

async function days(symbols: string[]) {
  let found: Map<string, SparkDay> | undefined;
  if (yahooNow.ready()) await yahooNow.ask(sparkUrl(symbols.map(yahooName), Date.now()), (answer) => { found = readSpark(answer as SparkAnswer); });
  if (!found) throw new HttpError(502, "No prices right now");
  return new Map(symbols.flatMap((symbol) => {
    const day = found!.get(yahooName(symbol));
    return day ? [[symbol, day] as const] : [];
  }));
}

const FROM_YAHOO: Source = { known, days, minutes: async (symbol) => (await intraday(symbol, 1)).bars };

const isWatched = (a: Partial<Watched> | null): a is Watched => !!a && typeof a.symbol === "string" && /^[\^A-Z][A-Z0-9.$-]{0,14}$/.test(a.symbol) &&
  ["price", "sma50", "sma200"].includes(a.kind!) && typeof a.above === "boolean" && Number.isFinite(a.since) &&
  (a.kind === "price" ? Number.isFinite(a.target) : a.target === null);

/** Answers by each alert's place in what was sent. */
export async function checkSent(input: unknown, source = FROM_YAHOO, now = Date.now()): Promise<CheckAnswer> {
  const { alerts } = (input ?? {}) as { alerts?: unknown };
  if (!Array.isArray(alerts) || alerts.length > MOST || !alerts.every(isWatched)) throw new HttpError(400, `Send at most ${MOST} alerts`);
  const { met, failed, unknown } = await checkAlerts(alerts, source, now);
  const place = (alert: Watched) => alerts.indexOf(alert);
  return { met: met.map(({ alert, at, price, level }) => ({ alert: place(alert), at, price, level })), failed: failed.map(place), unknown: unknown.map(place) };
}
