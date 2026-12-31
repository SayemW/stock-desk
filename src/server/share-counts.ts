// Yahoo's count of a company's shares, for those that SEC's data gives none for. Only where one listed
// share is one of the shares counted: a missing market value is better than one ten times too large.
import { companyKey } from "./sec-names.ts";
import { covers } from "./bulk.ts";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { bulk, yahooName } from "./yahoo.ts";
import { WORTH } from "../shared/groups.ts";
import { countOn, USED_FOR } from "../shared/past-company.ts";
import { inSingleShares } from "../shared/share-units.ts";
import type { Company, Split, SymbolInfo, YahooCount } from "../shared/types.ts";
import { sharesNow, untilSplit } from "../shared/usable-count.ts";

// Without a count, `why` says what stands in its way.
db.exec(`CREATE TABLE IF NOT EXISTS share_counts (
  symbol TEXT PRIMARY KEY, shares REAL, day TEXT, why TEXT, checked_at INTEGER NOT NULL
)`);

export interface Count {
  shares: number;
  /** The day it is of. */
  day: string;
  /** What the company reports in. */
  currency: string;
}

/** Each is asked for again once in so many days on which anybody looks: a twentieth a day, not all at once after a month. */
const ROUND = 20;
/** An answer younger than this is today's, whatever the hour of yesterday's look. */
const TODAY = 20 * 3_600_000;
/** Two classes of one company whose prices are further apart than this aren't worth the same share of it. */
const APART = 1.25;

const TYPES = ["quarterlyOrdinarySharesNumber", "annualOrdinarySharesNumber"];
type Entry = { asOfDate: string; currencyCode: string; reportedValue: { raw: number } } | null;
export interface CountAnswer {
  timeseries?: { result?: ({ meta: { type: string[] } } & Record<string, unknown>)[] };
}

export function latestCount(answer: CountAnswer): Count | null {
  const entries = (answer.timeseries?.result ?? []).flatMap((r) => TYPES.flatMap((type) => (r[type] as Entry[] | undefined) ?? []));
  const counts = entries.flatMap((e) => (e && e.reportedValue.raw > 0 ? [{ shares: e.reportedValue.raw, day: e.asOfDate, currency: e.currencyCode }] : []));
  return counts.sort((a, b) => a.day.localeCompare(b.day)).at(-1) ?? null;
}

async function fetchCount(symbol: string): Promise<Count | null> {
  const now = Math.floor(Date.now() / 1000);
  const query = `type=${TYPES.join(",")}&period1=${now - (USED_FOR / 1000)}&period2=${now}`;
  const url = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(yahooName(symbol))}?${query}`;
  return latestCount((await (await bulk(url)).json()) as CountAnswer);
}

/** How foreign companies end their names. */
const FOREIGN = /(^|[\s,])(public limited|p\.?l\.?c|s\.?a\.?b?|s\.?p\.?a|a\/s|a\.?g|n\.?v|s\.?e|a\.?s\.?a|a\.?b|oyj)\.?(?=$|[\s,])/i;

/**
 * Why a listing can't be taken as one of the shares counted. The exchange lists some American
 * receipts as "Common Stock", so a company that looks foreign must be listed as ordinary shares.
 */
export function unlike(info: SymbolInfo, currency = "USD"): string | null {
  if (info.receipt) return "receipt";
  if (info.ordinary) return null;
  return FOREIGN.test(info.name) || !["USD", "CAD"].includes(currency) ? "maybe a receipt" : null;
}

/** Listed classes of one company at very different prices, like Berkshire's: the count is of only one of them. */
export function unequalClasses(symbols: readonly SymbolInfo[], price: (symbol: string) => number | null): Set<string> {
  const companies = Map.groupBy(symbols, (s) => companyKey(s.name));
  return new Set([...companies.values()].flatMap((listed) => {
    const prices = listed.flatMap((s) => price(s.symbol) ?? []);
    return listed.length > 1 && Math.max(...prices) > APART * Math.min(...prices) ? listed.map((s) => s.symbol) : [];
  }));
}

/** The average volume of the last 50 sessions stored; 0 without any. */
function usualVolume(symbol: string): number {
  const row = db.prepare(`SELECT avg(json_extract(value, '$.volume')) AS volume FROM prices, json_each(prices.bars)
    WHERE symbol = ? AND key >= json_array_length(prices.bars) - 50
    AND (json_extract(value, '$.volume') > 0 OR json_extract(value, '$.volume') = 0 AND json_extract(value, '$.high') <= json_extract(value, '$.low'))`).get(symbol);
  return Number(row?.volume ?? 0);
}

/** Why a count can't be used, if it can't. */
function wrong(info: SymbolInfo, count: Count | null): string | null {
  if (!count) return "no count at Yahoo";
  // Companies that keep issuing shares, or whose split nobody lists, outgrow their count.
  return unlike(info, count.currency) ?? (usualVolume(info.symbol) > count.shares ? "more traded in a day" : null);
}

/** Of its last whole day. */
function lastClose(symbol: string): number | null {
  const row = db.prepare("SELECT json_extract(bars, iif(json_extract(bars, '$[#-1].partial'), '$[#-2].close', '$[#-1].close')) AS close FROM prices WHERE symbol = ? AND bars IS NOT NULL").get(symbol);
  return row?.close ? Number(row.close) : null;
}

/** Whether a count is from before the latest split, or from before the day that a merged blank check ceased to be a shell. */
const isBefore = (day: string, splits: readonly Pick<Split, "date">[], ceased: unknown): boolean => splits.some((s) => s.date > day) || String(ceased ?? "") > day;

/** The companies for which SEC's data has no count that can be used, with what Yahoo was asked. */
function uncounted(): Map<string, { checked: number; isOld: boolean }> {
  const today = new Date().toISOString().slice(0, 10), rows = db.prepare(`SELECT c.symbol, c.data, p.splits, s.checked_at AS checked, s.day
    FROM companies c LEFT JOIN share_counts s ON s.symbol = c.symbol LEFT JOIN prices p ON p.symbol = c.symbol WHERE c.outcome != 'failed'`);
  const found = new Map<string, { checked: number; isOld: boolean }>();
  for (const r of rows.iterate()) {
    const splits = JSON.parse(String(r.splits ?? "[]")) as Split[];
    const company = r.data ? (JSON.parse(String(r.data)) as Company) : null;
    if (company && sharesNow(inSingleShares(untilSplit(company, splits)), today)) continue;
    found.set(String(r.symbol), { checked: Number(r.checked ?? 0), isOld: !!r.day && isBefore(String(r.day), splits, company?.ceasedShell) });
  }
  return found;
}

/**
 * Of the stocks that SEC gives no usable count for: those never asked for here, those that split or merged after the day of
 * their count, as it can't be used until Yahoo has a later one, and the longest unasked, in the round. With `since` all
 * without an answer from after it.
 */
function due(symbols: readonly SymbolInfo[], since?: number): SymbolInfo[] {
  const found = uncounted();
  const without = symbols.filter((s) => found.has(s.symbol)), checked = (s: SymbolInfo) => found.get(s.symbol)!.checked;
  if (since !== undefined) return without.filter((s) => checked(s) <= since);
  const old = without.filter((s) => checked(s) <= Date.now() - TODAY), now = old.filter((s) => !checked(s) || found.get(s.symbol)!.isOld);
  // Those of today count, so that the next look of the same day doesn't take the next twentieth.
  const turn = Math.max(0, Math.ceil(without.length / ROUND) - (without.length - old.length));
  const rest = old.filter((s) => !now.includes(s)).sort((a, b) => checked(a) - checked(b)).slice(0, turn);
  return [...now, ...rest];
}

function save(symbol: string, count: Count | null, why: string | null): void {
  db.prepare("INSERT OR REPLACE INTO share_counts VALUES (?, ?, ?, ?, ?)")
    .run(symbol, why ? null : (count?.shares ?? null), count?.day ?? null, why, Date.now());
}

export interface KeptCount { symbol: string; shares: number | null; day: string | null; why: string | null; checked: number }
/** For a machine that begins empty each evening: with these it asks only for those that are due. */
export const allCounts = () => db.prepare("SELECT symbol, shares, day, why, checked_at AS checked FROM share_counts ORDER BY symbol").all() as unknown as KeptCount[];
export function takeCounts(counts: readonly KeptCount[] = []): void {
  const put = db.prepare("INSERT OR IGNORE INTO share_counts VALUES (?, ?, ?, ?, ?)");
  for (const { symbol, shares, day, why, checked } of counts) put.run(symbol, shares, day, why, checked);
}

interface Options {
  fetch?: typeof fetchCount;
  /** Asks for all without an answer from after this moment, not only for those that are due. */
  since?: number;
  progress?: (done: number, total: number) => void;
}

/** How many failures in a row mean that Yahoo can't be reached, or doesn't want to be. */
const GIVE_UP = 10;

/** Asks for the counts that are due. A failure leaves what there was, for another time. Returns how many it stored. */
export async function downloadShareCounts(
  symbols: readonly SymbolInfo[], { fetch = fetchCount, since, progress }: Options = {},
): Promise<number> {
  const unequal = unequalClasses(symbols, lastClose);
  const look = async (info: SymbolInfo) => {
    const worth = WORTH.get(info.symbol);
    const why = unlike(info) ?? (unequal.has(info.symbol) && !worth ? "unequal classes" : null);
    if (why) return save(info.symbol, null, why);
    const found = await fetch(info.symbol), count = found && { ...found, shares: found.shares * (worth ?? 1) };
    save(info.symbol, count, wrong(info, count));
  };
  const queue = due(symbols, since);
  let failures = 0, stored = 0;
  for (const [i, info] of queue.entries()) {
    try {
      await look(info);
      failures = 0;
      stored++;
    } catch (error) {
      if (failures++ === 0) console.error(`Share count for ${info.symbol}:`, (error as Error).message);
      if (failures >= GIVE_UP || (error instanceof HttpError && error.status === 429)) break;
    }
    progress?.(i + 1, queue.length);
  }
  return stored;
}

/**
 * Whether Yahoo has been asked for nearly all counts that SEC doesn't give; it needn't have one, and a refusal is made
 * good later. A new app gets them last. Until then groups' ranks are up to 32 places off and the RS Rating a point.
 */
export function areCounted(symbols: readonly string[]): boolean {
  const listed = new Set(symbols), without = [...uncounted()].filter(([symbol]) => listed.has(symbol));
  return !without.length || covers(without.filter(([, { checked }]) => checked).length, without.length);
}

/**
 * Yahoo's count of a stock's shares; null without one that can be used. After a split Yahoo changes
 * some counts and not others, so one from before the latest split isn't used; nor one of the shell that a company was.
 */
export function yahooCount(symbol: string): YahooCount | null {
  const row = db.prepare(`SELECT c.shares, c.day, p.splits, json_extract(o.data, '$.ceasedShell') AS ceased FROM share_counts c LEFT JOIN prices p ON p.symbol = c.symbol LEFT JOIN companies o ON o.symbol = c.symbol
    WHERE c.symbol = ? AND c.shares IS NOT NULL`).get(symbol);
  if (!row) return null;
  const splits = row.splits ? (JSON.parse(String(row.splits)) as { date: string }[]) : [], day = String(row.day);
  return isBefore(day, splits, row.ceased) ? null : { shares: Number(row.shares), day };
}

/** The same, if it counts on a past `day`, or now. */
export const yahooShares = (symbol: string, day?: string, now?: number): number | null => countOn(yahooCount(symbol), day, now);

/** For the log of a night: stocks of which more are traded in a usual day than there are by the count that is shown. Some are so; it changes nothing. */
export function outnumbered(companies: Iterable<Pick<Company, "symbol" | "shares">>): string {
  const names = Array.from(companies).filter(({ symbol, shares }) => shares && usualVolume(symbol) > shares).map((c) => c.symbol);
  return `Stocks worth less than a usual day's trading: ${names.length}${names.length ? ` (${names.join(", ")})` : ""}`;
}
