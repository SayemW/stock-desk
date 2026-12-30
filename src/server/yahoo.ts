// Daily prices, volume and splits.
import { createHash } from "node:crypto";
import { corrected, CORRECTIONS } from "../shared/corrections.ts";
import { noteOdd } from "./odd-splits.ts";
import { withLostDays } from "./lost-day.ts";
import { foundSplits, isLarge, judgeJump, openSince, type DayAsked } from "./found-splits.ts";
import { storedHistory } from "./bulk.ts";
import { cached, lastCached } from "./db.ts";
import { HttpError, politeClient, unlessLimited } from "./fetch.ts";
import { closedAt, lastClosedSession, sessionBefore } from "../shared/calendar.ts";
import { currentSession, hasOlder, isCut, isEve } from "../shared/catch-up.ts";
import { exactBefore, joined, splitsOnLast, withFront, type Joined, type Stored } from "../shared/cut-join.ts";
import { SETTLED } from "../shared/night-due.ts";
import { yahooName } from "../shared/spark.ts";
import { withAhead } from "../shared/split-ahead.ts";
import { KEPT } from "../shared/past-day.ts";
import { repairSplits } from "../shared/split-repair.ts";
import { withoutPartVolumes } from "../shared/unknown-days.ts";
import type { Bar, History } from "../shared/types.ts";
import { emptyDay, parseChart, withDay, type ChartAnswer } from "../shared/yahoo-chart.ts";

export { parseChart, yahooName };

const get = politeClient(200);
// The bulk download has its own pace, so that it never holds up the stock being looked at.
// Yahoo refused everything for a while after about 2,000 stocks at eight a second.
const getInBulk = politeClient(400);
/** For anything else asked about all stocks: they share one pace. */
export const bulk = getInBulk;

/** Yahoo gave the last days of a stock that has traded for long: at times it has no more of one for some hours, above all when it has just split. */
class CutShort extends Error {
  readonly cut: History;
  /** The close before the first of them, on the shares of that day. */
  readonly before: number | null;
  constructor(cut: History, before: number | null) {
    super(`Only the days since ${cut.bars[0]!.time} came for ${cut.symbol}`);
    this.cut = cut;
    this.before = before;
  }
}

const A_MONTH = "range=1mo";
/**
 * An answer that was cut short with the mark for that. A split listed for after its last day, as Yahoo does some hours ahead, isn't
 * in its prices, and the figures would go by it at once: it's left out until its day has come. Where the stock hasn't traded since that day's
 * bell, Yahoo puts the last close on the new shares some minutes later, and names it as the one `before`, too: then the split stays.
 * A month never has the older days, so it can't say that they are gone.
 */
function eveMarked(given: History, range: string, before: number | null): History {
  if (range === A_MONTH || !isCut(given.bars, given.firstTradeDate)) return given;
  const { time: until, close } = given.bars.at(-1)!, now = Date.now();
  const day = before !== null && Math.abs(before / close - 1) < 1e-4 ? currentSession(now) : until, all = { ...given, splits: given.splits.filter((s) => s.date <= day) };
  return isEve(all, lastClosedSession(now)) ? { ...all, wasCut: true } : all;
}

/** `refuses`: which of the answers without the older days are an error. `stored`: the prices kept from before, for days that Yahoo has lost since. */
async function fetchChart(client: typeof get, symbol: string, range: string, { interval = "1d", stored = [] as readonly Bar[], hours = true, refuses = (() => false) as (bars: readonly Bar[]) => boolean } = {}): Promise<History> {
  const name = encodeURIComponent(yahooName(symbol));
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${name}?${range}&interval=${interval}&events=div%7Csplit`;
  const answer = (await (await client(url)).json()) as ChartAnswer, given = parseChart(symbol, answer, Date.now(), stored), missing = emptyDay(answer);
  noteOdd(symbol, answer);
  if (interval !== "1d") return given;
  const before = answer.chart.result?.[0]?.meta.chartPreviousClose ?? null, read = eveMarked(given, range, before);
  if (isCut(read.bars, read.firstTradeDate) && refuses(read.bars)) throw new CutShort(read, before);
  const all = await withLostDays(client, answer, read, { stored, hours });
  // A session that isn't over has no close yet, and needn't be asked for.
  if (!missing || missing > lastClosedSession(Date.now())) return onSplitDay(client, all);
  const one = await oneDay(client, symbol).catch(unlessLimited(() => null));
  return one ? withDay(all, missing, one, isLarge) : all;
}

/** On the day of a split the close before it is asked for: the long answers can have it in whole cents of the old shares, times the split. */
async function onSplitDay(client: typeof get, all: History): Promise<History> {
  if (!splitsOnLast(all)) return all;
  const asked = await closeBefore(client, all.symbol, all.bars.at(-1)!.time).catch(unlessLimited(() => null));
  return asked ? { ...all, bars: exactBefore(all.bars, all.splits, asked.close) } : all;
}

/** The latest day alone. For hours of the night Yahoo can leave a day empty in the longer answers that it has here. */
async function oneDay(client: typeof get, symbol: string): Promise<ChartAnswer> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooName(symbol))}?range=1d&interval=1d`;
  return (await (await client(url)).json()) as ChartAnswer;
}

/**
 * How prices are put right: raise the number when the rules change. A new correction changes it by
 * itself. Stored prices read another way are put right again (see stored-repair.ts).
 */
export const PRICE_READING = `1 ${createHash("sha256").update(JSON.stringify(CORRECTIONS)).digest("hex").slice(0, 8)}`;

/** With old prices on today's share count where Yahoo's own aren't. Doing it again changes nothing. */
export function repaired(raw: History): History {
  // What is known goes first, and the table before what was found: the repair leaves out days whose jump it can't explain.
  const all = corrected(raw, [...CORRECTIONS, ...foundSplits(raw.symbol)]);
  const { bars, splits } = repairSplits(all.bars, all.splits), since = openSince(raw.symbol, bars);
  // Neither a change nor a rating rather than a wrong one, until the jump is explained.
  return { ...all, bars: since ? bars.filter((b) => b.time >= since) : bars, splits };
}

/** The close before `day` on that day's shares, and its volume by the head; null once Yahoo's latest day is another one, or has no prices. */
async function closeBefore(client: typeof get, symbol: string, day: string): Promise<DayAsked | null> {
  const answer = await oneDay(client, symbol);
  const [result] = answer.chart.result ?? [];
  // Without this, `parseChart` would say that the stock has no prices at all.
  if (!result?.timestamp) return null;
  const { chartPreviousClose: close, regularMarketVolume: volume = null } = result.meta;
  return close && parseChart(symbol, answer).bars.at(-1)?.time === day ? { close, volume } : null;
}

/** `repaired`; but where the latest day is far from the one before, or alone, Yahoo is asked whether it began with a split. */
async function looked(client: typeof get, raw: History): Promise<History> {
  const after = repaired(raw), day = raw.bars.at(-1)?.time;
  if (!day || raw.bars.length < 2 || (after.bars[0]?.time !== day && !isLarge(after.bars))) return after;
  await judgeJump(raw, () => closeBefore(client, raw.symbol, day));
  return repaired(raw);
}

/** How far back the splits go that come with a stock's prices. */
export const SPLIT_YEARS = 5;

/**
 * The latest day of an answer that was cut short and lists no split, behind the stored ones: Yahoo leaves the older days out
 * from the evening before a split on. The answer for that day alone names the close before it. Null where that isn't the stored one.
 */
async function dayBehind(cut: History, stored: Stored): Promise<Joined | null> {
  const { time: day } = cut.bars.at(-1)!, had = stored.bars.filter((b) => !b.partial && b.time < day), last = had.at(-1);
  // With a split or a dividend that day, or a session missing before it, the close before says too little: of a price of cents it passes half a cent.
  if (last?.time !== sessionBefore(day) || [...cut.splits, ...stored.splits, ...cut.dividends ?? []].some(({ date }) => date > last.time)) return null;
  const one = await oneDay(getInBulk, cut.symbol).catch(unlessLimited(() => null)), all = one && withDay({ ...cut, ...stored, bars: had }, day, one, () => false);
  return all?.bars.at(-1)!.time === day ? { ...all, isJoined: true } : null;
}

/** Five years as Yahoo gives them. `stored` and `hours` as in `fetchChart`. Cut short, they're asked for once more by their dates. If that is, too, it's all there is, but where the older days are stored: then it goes on behind them (`joined`, `dayBehind`), or is an error. With `stored` days, a split that begins next session is known before it's listed (`withAhead`). */
export async function rawRecent(symbol: string, stored: Stored | null = null, hours = true): Promise<History | Joined> {
  const had = stored?.bars ?? [], ask = (range: string, refuses: (bars: readonly Bar[]) => boolean) => fetchChart(getInBulk, symbol, range, { stored: had, hours, refuses });
  const cutShort = (goOn: (error: CutShort) => Promise<History | Joined>) => (error: unknown) => {
    if (error instanceof CutShort) return goOn(error);
    throw error;
  };
  const known = (answer: History) => withAhead(answer, stored, lastClosedSession(Date.now()));
  return ask(`range=${SPLIT_YEARS}y`, () => true).catch(cutShort(() => {
    const now = new Date(), since = Date.UTC(now.getUTCFullYear() - SPLIT_YEARS, now.getUTCMonth(), now.getUTCDate());
    return ask(`period1=${since / 1000}&period2=9999999999`, (bars) => hasOlder(had, bars));
  })).then(known).catch(cutShort(async (error) => {
    const all = stored && (joined(error.cut, stored, error.before) ?? await dayBehind(error.cut, stored));
    if (!all) throw error;
    return all;
  }));
}
export const putRight = (raw: History): Promise<History> => looked(getInBulk, raw);

/** Two years of bars. Five are asked for, because older splits still matter to older earnings. Without `hours`, a day that Yahoo has lost is left out, for `fillLost` to bring. */
export async function recentHistory(symbol: string, kept: Stored | null = null, hours = true): Promise<History> {
  const all = await looked(getInBulk, await rawRecent(symbol, kept, hours));
  return { ...all, bars: all.bars.slice(-KEPT) };
}

/** All splits since its first day of trading, by a small answer: with a price for each quarter only. */
export const oldSplits = async (symbol: string) => (await fetchChart(getInBulk, symbol, "range=max", { interval: "3mo" })).splits;

/** What is kept of a stock's prices from one day to the next. */
export type Kept = Stored;

/** Fewer days in common than this can't show that the two are on the same share count. */
const COMMON = 5;

/**
 * The stored prices with the last month's put over their end. Null where that wouldn't be right, and
 * all of them have to be fetched: after a split, a spin-off or a correction, which change old prices.
 */
export function extendHistory(kept: Kept, month: History): History | null {
  const stored = new Map(kept.bars.map((b) => [b.time, b]));
  const common = month.bars.filter((b) => stored.has(b.time) && !stored.get(b.time)!.partial);
  const [first] = common;
  const known = new Set(kept.splits.map((s) => s.date));
  if (!first || !kept.dividends || common.length < COMMON || month.splits.some((s) => !known.has(s.date))) return null;
  // The oldest day in common has long settled, so any difference is an adjustment.
  if (Math.abs(first.close / stored.get(first.time)!.close - 1) > 1e-4) return null;
  const bars = [...kept.bars.filter((b) => b.time < first.time), ...month.bars.filter((b) => b.time >= first.time)];
  const paid = new Map([...kept.dividends, ...(month.dividends ?? [])].map((d) => [d.date, d]));
  return {
    ...month,
    bars: bars.slice(-KEPT),
    splits: kept.splits,
    dividends: [...paid.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/** The same as `recentHistory`, fetching only the last month where the rest is stored and still right. */
export async function updatedHistory(symbol: string, kept: Kept | null): Promise<History> {
  const month = kept?.bars.length ? await fetchChart(getInBulk, symbol, A_MONTH, { stored: kept.bars }).catch((error: unknown) => {
    if (error instanceof HttpError || !(error as Error).message.startsWith("No prices for")) throw error;
    // It hasn't traded for a month, which doesn't mean that it never did.
    return null;
  }) : null;
  const extended = month && extendHistory(kept!, month);
  // Also what was stored before prices were put right.
  return extended ? looked(getInBulk, extended) : recentHistory(symbol, kept);
}

/**
 * For some hours of the night Yahoo has the latest day of some indexes empty, though it gave it before.
 * A whole day that was there isn't given up for such an answer.
 */
export function keepingLastDay(before: History | null, now: History): History {
  const had = before?.bars.at(-1), has = now.bars.at(-1);
  return had && has && !had.partial && had.time > has.time ? before! : now;
}

/**
 * An answer that was cut short, as at times when a stock has just split, with the older days from what the chart had before or
 * from the stored ones. The latest day goes on by the close before it, or as a jump to be looked at for a split; where neither
 * fits, and without older days, it stays as it came: days on other shares side by side would be wrong.
 */
async function withOlder(cut: History, before: History | null): Promise<History> {
  const { time: day, partial } = cut.bars.at(-1)!;
  const known = [before, storedHistory(cut.symbol)].flatMap((h) => (h && !isCut(h.bars, cut.firstTradeDate) ? [h] : []));
  // A day as it was at noon doesn't stand for the whole one that came.
  const older = known.map((h) => ({ ...h, bars: partial ? h.bars : h.bars.filter((b) => !b.partial) })).sort((a, b) => b.bars.at(-1)!.time.localeCompare(a.bars.at(-1)!.time))[0];
  if (!older) return cut;
  // By a split that the answer lists, also while its first day is still trading: `withDay` takes none that is. The stored days go first, as the chart's may be on the new shares already.
  const all = known.toReversed().map((h) => joined(cut, h)).find((h) => h !== null);
  if (all) return withFront({ ...cut, bars: all.bars, splits: all.splits, dividends: all.dividends ?? cut.dividends }, before);
  const more = older.bars.at(-1)!.time < day ? withDay(older, day, await oneDay(get, cut.symbol), isLarge) : older;
  if (more.bars.at(-1)!.time < day) return cut;
  // One that is still to come isn't in these days, and `joined` has put none on its shares.
  const splits = new Map([...more.splits, ...cut.splits.filter((s) => s.date <= day)].map((s) => [s.date, s]));
  return { ...cut, bars: more.bars, splits: [...splits.values()].sort((a, b) => a.date.localeCompare(b.date)), dividends: more.dividends ?? cut.dividends };
}

/** An index's volume is too low, too, for the first hour after the bell. That counts as not known, which is 0 for an index (market.ts). */
function withoutFreshVolume(bars: readonly Bar[], now: number): Bar[] {
  const last = bars.at(-1);
  return last && !last.partial && now < closedAt(last.time) + SETTLED * 60_000 ? bars.with(-1, { ...last, volume: 0 }) : [...bars];
}

export function history(symbol: string): Promise<History> {
  const key = `history:2:${symbol}`;
  // period1 is before 1970 so that old stocks start at their first trading day.
  return cached(key, 15 * 60_000, async () => {
    const last = lastCached<History>(key);
    const got = await fetchChart(get, symbol, "period1=-2208988800&period2=9999999999", { stored: last?.bars });
    const raw = isCut(got.bars, got.firstTradeDate) ? await withOlder(got, last).catch(unlessLimited(() => got)) : got;
    // The chart shows even if the look for a split fails.
    const whole = await looked(get, raw).catch(unlessLimited(() => repaired(raw)));
    return keepingLastDay(last, symbol.startsWith("^") ? { ...whole, bars: withoutFreshVolume(withoutPartVolumes(whole.bars), Date.now()) } : whole);
  });
}
