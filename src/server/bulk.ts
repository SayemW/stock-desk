// Two years of daily bars for every stock, for ratings and screens. Resumes where it stopped.
import { BULK } from "./config.ts";
import { countable, db } from "./db.ts";
import { holdOff, HttpError } from "./fetch.ts";
import { giveWay } from "./give-way.ts";
import { sayOdd } from "./odd-splits.ts";
import { lookTogether, sayLost } from "./lost-day.ts";
import { PRICE_READING, type Kept } from "./yahoo.ts";
import { closedAt, lastClosedSession } from "../shared/calendar.ts";
import type { Bar, History, Split } from "../shared/types.ts";
import { eachOnce } from "../shared/yahoo-chart.ts";

db.exec(`CREATE TABLE IF NOT EXISTS prices (
  symbol TEXT PRIMARY KEY, outcome TEXT NOT NULL, bars TEXT, fetched_at INTEGER NOT NULL
)`);

// Added after the first databases were made. Splits put older earnings on today's shares.
const columns = new Set(db.prepare("PRAGMA table_info(prices)").all().map((c) => c.name));
// `reading` says how the prices were put right.
for (const column of ["splits", "first_trade", "dividends", "reading", "was_cut"]) {
  if (!columns.has(column)) db.exec(`ALTER TABLE prices ADD COLUMN ${column} TEXT`);
}
countable("prices");

// When a stock was last fetched whole, and up to when its splits and dividends are known: a day by the short form brings
// none (catch-up.ts). Without a row it's the day its prices were fetched.
db.exec("CREATE TABLE IF NOT EXISTS fetched (symbol TEXT PRIMARY KEY, whole TEXT NOT NULL, events TEXT NOT NULL)");

export function bulkSplits(symbol: string): Split[] {
  const row = db.prepare("SELECT splits FROM prices WHERE symbol = ?").get(symbol);
  // Those kept from before a split listed twice was counted once still have both.
  return row?.splits ? eachOnce(JSON.parse(String(row.splits)) as Split[]) : [];
}

/** Prices this recent aren't fetched again, unless a session's have become final since. */
const FRESH = 12 * 3_600_000;
/** So many minutes after the close a session's prices are taken for final, as by the daily build. */
export const SETTLED = 75;
/**
 * So many minutes after the close the app at home goes by the prices that are in, and once more when they're final. Up to 14 minutes
 * after it 36 to 44 of 100 closes were another than from 17 on, as the closing auction came in between (28 December 2026).
 */
export const EARLY = 20;
/** Prices fetched before this are fetched again: those from during a session have its day half done, and right after it the closing auction can be missing. */
export const freshSince = (now: number): number => Math.max(now - FRESH, closedAt(lastClosedSession(now, SETTLED)) + SETTLED * 60_000);
/** Older than this and they can't be compared with the rest. */
const STALE = 24 * 3_600_000;

export interface BulkStatus {
  expected: number;
  /** Have prices. */
  loaded: number;
  /** The source says it has none: leave them out. */
  noData: number;
  /** Couldn't be downloaded; tried again next time. */
  failed: number;
  running: boolean;
  /** The download is over and nearly every symbol has recent prices or none to have. Compare nothing until true. */
  complete: boolean;
}

/** `lacking`: how many of them have prices whose newest day is still to come. */
export function bulkStatus(symbols: string[], running: boolean, lacking = 0): BulkStatus {
  const wanted = new Set(symbols), now = Date.now(), settled = closedAt(lastClosedSession(now, SETTLED)) + SETTLED * 60_000;
  const count = { ok: 0, none: 0, failed: 0 };
  for (const row of db.prepare("SELECT symbol, outcome, fetched_at FROM prices").all()) {
    // Old prices not yet refreshed count as neither loaded nor failed.
    // With no refresh to wait for, stored prices are used whatever their age. Over a weekend there are no newer ones to be had.
    if (BULK && row.outcome === "ok" && now - Number(row.fetched_at) > STALE && Number(row.fetched_at) < settled) continue;
    if (wanted.has(String(row.symbol))) count[row.outcome as keyof typeof count]++;
  }
  return {
    expected: wanted.size,
    loaded: count.ok,
    noData: count.none,
    failed: count.failed,
    running,
    complete: !running && covers(count.ok + count.none - lacking, wanted.size),
  };
}

/**
 * Whether enough stocks are accounted for to compare them. A few may have failed, or been listed since
 * the data was built, and those mustn't take the ratings away from all the others.
 */
export function covers(have: number, wanted: number): boolean {
  return wanted > 0 && have >= Math.ceil(wanted * 0.99);
}

let holds = false;
/** From now on a last day from before its closing auction isn't taken for whole. For the app at home: the build looks after its own. */
export const holdEarly = () => { holds = true; };
/** From when on a day's prices have its closing auction. */
export const auctionIn = (day: string) => closedAt(day) + EARLY * 60_000;

/** To be stored: until its closing auction is in, a last day is marked as still trading. The mark stays with it, whatever becomes of later answers. */
function marked(bars: readonly Bar[]): readonly Bar[] {
  const last = bars.at(-1);
  return holds && last && !last.partial && Date.now() < auctionIn(last.time) ? bars.with(-1, { ...last, partial: true }) : bars;
}

/** Whether a day so marked is over by now: its price would pass for the close, so it's held back until a later one is there. */
const isHeld = (day: string, partial: unknown) => holds && !!partial && Date.now() >= auctionIn(day);
/** Stored bars as they may be shown and ranked. */
export const sureBars = (bars: Bar[]): Bar[] => (bars.length && isHeld(bars.at(-1)!.time, bars.at(-1)!.partial) ? bars.slice(0, -1) : bars);

/** The latest day of each of `symbols` with stored prices, but for one held back. */
export async function lastDays(symbols: Iterable<string>): Promise<Map<string, string>> {
  const wanted = new Set(symbols), days = new Map<string, string>(), pause = giveWay();
  const query = db.prepare(`SELECT symbol, json_extract(bars, '$[#-1].time') AS day, json_extract(bars, '$[#-1].partial') AS partial, json_extract(bars, '$[#-2].time') AS before FROM prices
    WHERE outcome = 'ok' AND bars IS NOT NULL`);
  for (const row of query.iterate()) {
    await pause();
    const day = row.partial && isHeld(String(row.day), true) ? row.before : row.day;
    if (day !== null && wanted.has(String(row.symbol))) days.set(String(row.symbol), String(day));
  }
  return days;
}

/** The day that most of them have for their latest; null for none. */
export function commonDay(days: Iterable<string>): string | null {
  const stocks = new Map<string, number>();
  for (const day of days) stocks.set(day, (stocks.get(day) ?? 0) + 1);
  const [most] = [...stocks].sort(([a, m], [b, n]) => n - m || b.localeCompare(a));
  return most?.[0] ?? null;
}

/** The latest day most of `symbols` with stored prices have them for; null with nothing stored. */
export const storedDay = async (symbols: Iterable<string>): Promise<string | null> => commonDay((await lastDays(symbols)).values());

/** So many stocks say which days there were; all of them would take too long. */
const ASKED = 200;

/**
 * The days up to `last` on which most stocks have a price, oldest first. Goes by some of those that
 * reach that day: the few that hardly trade miss days, but not most.
 */
export function tradedDays(symbols: Iterable<string>, last: string): string[] {
  const wanted = new Set(symbols), days = new Map<string, number>();
  const rows = db.prepare(`SELECT symbol, bars FROM prices WHERE outcome = 'ok' AND json_extract(bars, '$[#-1].time') = ? ORDER BY symbol`).iterate(last);
  let asked = 0;
  for (const { symbol, bars } of rows) {
    if (!wanted.has(String(symbol))) continue;
    for (const { time } of JSON.parse(String(bars)) as Bar[]) days.set(time, (days.get(time) ?? 0) + 1);
    if (++asked === ASKED) break;
  }
  return [...days].flatMap(([day, n]) => (n > asked / 2 ? [day] : [])).sort();
}

/**
 * The daily bars of each of `symbols` that has them, one at a time so that they needn't all be in
 * memory. After a failed refresh these are the older bars, and `bulkStatus` isn't complete.
 */
export function* allBars(symbols: Iterable<string>): Generator<[string, Bar[]]> {
  const wanted = new Set(symbols);
  for (const row of db.prepare("SELECT symbol, bars FROM prices WHERE bars IS NOT NULL ORDER BY symbol").iterate()) {
    const symbol = String(row.symbol);
    if (wanted.has(symbol)) yield [symbol, sureBars(JSON.parse(String(row.bars)) as Bar[])];
  }
}

/** One stock's, as stored; none for one without. */
export function barsOf(symbol: string): Bar[] {
  const row = db.prepare("SELECT bars FROM prices WHERE symbol = ? AND bars IS NOT NULL").get(symbol);
  return row ? JSON.parse(String(row.bars)) as Bar[] : [];
}

function save(symbol: string, outcome: "ok" | "none" | "failed", history: History | null): void {
  // A failed refresh is recorded as one, and keeps the bars there already.
  db.prepare(`INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, first_trade, dividends, reading, was_cut)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (symbol) DO UPDATE SET outcome = excluded.outcome, fetched_at = excluded.fetched_at,
      bars = CASE WHEN excluded.outcome = 'failed' THEN prices.bars ELSE excluded.bars END,
      splits = CASE WHEN excluded.outcome = 'failed' THEN prices.splits ELSE excluded.splits END,
      first_trade = CASE WHEN excluded.outcome = 'failed' THEN prices.first_trade ELSE excluded.first_trade END,
      dividends = CASE WHEN excluded.outcome = 'failed' THEN prices.dividends ELSE excluded.dividends END,
      reading = CASE WHEN excluded.outcome = 'failed' THEN prices.reading ELSE excluded.reading END,
      was_cut = CASE WHEN excluded.outcome = 'failed' THEN prices.was_cut ELSE excluded.was_cut END`)
    .run(symbol, outcome, history && JSON.stringify(marked(history.bars)), Date.now(), history && JSON.stringify(history.splits),
      history?.firstTradeDate ?? null, history?.dividends ? JSON.stringify(history.dividends) : null, PRICE_READING, history?.wasCut ? "1" : null);
}

/** One that didn't come by `download`. */
export const saveHistory = (history: History): void => save(history.symbol, "ok", history);

/** A stock's days with a later one put after them. What came with its history stays, but that it was cut short: that was about the day before. */
export function saveBars(symbol: string, bars: readonly Bar[]): void {
  db.prepare("UPDATE prices SET bars = ?, outcome = 'ok', fetched_at = ?, was_cut = NULL WHERE symbol = ?").run(JSON.stringify(marked(bars)), Date.now(), symbol);
}

/** A stock's days with earlier ones filled in. When it was asked for and how that went stays: this says nothing of its newest day. */
export function saveFilled(symbol: string, bars: readonly Bar[]): void {
  db.prepare("UPDATE prices SET bars = ? WHERE symbol = ?").run(JSON.stringify(bars), symbol);
}

interface Options {
  // More than one has requests already waiting their turn, which a pause can't call back.
  workers?: number;
  /** How long every worker holds off after one is told to slow down. */
  pause?: number;
  /** Prices fetched after this moment aren't fetched again. */
  since?: number;
  progress?: (done: number, total: number) => void;
  /** Told to slow down, it goes on at `until`. */
  held?: (error: unknown, until: number) => void;
}

type Fetch = (symbol: string) => Promise<History>;

const tooMany = (error: unknown) => error instanceof HttpError && error.status === 429;

/** Whether the source says that it has none, which is an answer and no failure. */
export const isNone = (error: unknown) => (error instanceof HttpError && error.status === 404) || (error as Error).message.startsWith("No prices for");

/** Stores that a stock's prices couldn't be had, and says how: "none" where the source has none. */
function saveFailure(symbol: string, error: unknown): "none" | "refused" | "failed" {
  const none = isNone(error);
  save(symbol, none ? "none" : "failed", null);
  if (none) return "none";
  return tooMany(error) ? "refused" : "failed";
}

/** Fetches and stores one stock's prices; "refused" once waiting hasn't helped. */
async function downloadOne(symbol: string, fetchHistory: Fetch, gate: ReturnType<typeof holdOff>, hold: (error: unknown, attempt: number) => void) {
  for (let attempt = 1; ; attempt++) {
    await gate.wait();
    try {
      save(symbol, "ok", await fetchHistory(symbol));
      return "ok";
    } catch (error) {
      if (!tooMany(error) || attempt > 3) return saveFailure(symbol, error);
      hold(error, attempt);
    }
  }
}

export async function download(
  symbols: string[],
  fetchHistory: Fetch,
  { workers = 1, pause = 60_000, since = freshSince(Date.now()), progress, held }: Options = {},
): Promise<void> {
  const fresh = new Set(
    // Prices without dividends were stored by an older version, which didn't keep all that is needed now.
    db.prepare("SELECT symbol FROM prices WHERE fetched_at > ? AND (outcome = 'none' OR (outcome = 'ok' AND dividends IS NOT NULL))").all(since).map((r) => String(r.symbol)),
  );
  const queue = symbols.filter((s) => !fresh.has(s));
  lookTogether([...queue]);
  const total = queue.length;
  const gate = holdOff();
  const hold = (error: unknown, attempt: number) => {
    gate.hold(pause * attempt);
    held?.(error, Date.now() + pause * attempt);
  };
  let done = 0;
  let inARow = 0;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let symbol = queue.shift(); symbol; symbol = queue.shift()) {
        const outcome = await downloadOne(symbol, fetchHistory, gate, hold);
        inARow = outcome === "ok" || outcome === "none" ? 0 : inARow + 1;
        // Offline or shut out: stop asking, and carry on another time.
        if (outcome === "refused" || inARow >= 25) queue.length = 0;
        progress?.(++done, total);
      }
    }),
  );
  sayLost();
  sayOdd();
}

/** One stock's stored prices, to add new days to; null without any, or if they were put right another way. */
export function keptPrices(symbol: string): Kept | null {
  const row = db.prepare("SELECT bars, splits, dividends FROM prices WHERE symbol = ? AND bars IS NOT NULL AND reading = ?").get(symbol, PRICE_READING);
  if (!row) return null;
  return {
    bars: JSON.parse(String(row.bars)) as Bar[],
    splits: row.splits ? (JSON.parse(String(row.splits)) as Split[]) : [],
    dividends: row.dividends ? (JSON.parse(String(row.dividends)) as History["dividends"]) : undefined,
  };
}

/** All that is stored of one stock's prices; null without any. */
export function storedHistory(symbol: string): History | null {
  const row = db.prepare("SELECT bars, splits, dividends, first_trade, was_cut FROM prices WHERE symbol = ? AND bars IS NOT NULL").get(symbol);
  return row ? { symbol, bars: JSON.parse(String(row.bars)) as Bar[], splits: row.splits ? JSON.parse(String(row.splits)) as Split[] : [], fetchedAt: "",
    firstTradeDate: row.first_trade ? String(row.first_trade) : null, ...(row.dividends && { dividends: JSON.parse(String(row.dividends)) as History["dividends"] }), ...(row.was_cut && { wasCut: true }) } : null;
}

/** What is kept of each history besides its bars: missing for prices stored before it was. */
export function storedExtras(): Map<string, Pick<History, "firstTradeDate" | "dividends" | "eventsUntil" | "wasCut">> {
  const rows = db.prepare("SELECT symbol, first_trade, dividends, events, was_cut FROM prices LEFT JOIN fetched USING (symbol) WHERE bars IS NOT NULL").all();
  return new Map(rows.map((r) => [String(r.symbol), {
    firstTradeDate: r.first_trade ? String(r.first_trade) : null,
    dividends: r.dividends ? (JSON.parse(String(r.dividends)) as History["dividends"]) : undefined,
    ...(r.events && { eventsUntil: String(r.events) }), ...(r.was_cut && { wasCut: true }),
  }]));
}
