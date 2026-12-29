// Checks the alerts a page sends against prices of right now. The page keeps them, and asks once a minute.
import { bulkSplits, sureBars } from "./bulk.ts";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { intraday } from "./intraday.ts";
import { yahooNow } from "./patient.ts";
import { history, yahooName } from "./yahoo.ts";
import { askedOnce, checkAlerts, knownFrom, type Known, type Source, type Watched } from "../shared/alert-check.ts";
import type { CheckAnswer } from "../shared/alerts.ts";
import { newYork } from "../shared/calendar.ts";
import { readSpark, sparkUrl, type SparkAnswer, type SparkDay } from "../shared/spark.ts";
import type { Bar } from "../shared/types.ts";

const MOST = 100;

function known(symbol: string): Known | null {
  const row = db.prepare("SELECT bars, fetched_at FROM prices WHERE symbol = ? AND bars IS NOT NULL").get(symbol);
  return row ? knownFrom(sureBars(JSON.parse(String(row.bars)) as Bar[], Number(row.fetched_at)), bulkSplits(symbol), newYork(Date.now()).day) : null;
}

/** No download has an ETF, so its days are asked for when an alert waits for one. */
const others = askedOnce(async (symbol) => {
  const { bars, splits } = await history(symbol);
  return knownFrom(bars, splits, newYork(Date.now()).day);
});

async function days(symbols: string[]) {
  let found: Map<string, SparkDay> | undefined;
  if (yahooNow.ready()) await yahooNow.ask(sparkUrl(symbols.map(yahooName), Date.now()), (answer) => { found = readSpark(answer as SparkAnswer); });
  if (!found) throw new HttpError(502, "No prices right now");
  return new Map(symbols.flatMap((symbol) => {
    const day = found!.get(yahooName(symbol));
    return day ? [[symbol, day] as const] : [];
  }));
}

const FROM_YAHOO: Source = { known, others, days, minutes: async (symbol) => (await intraday(symbol, 1)).bars };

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
