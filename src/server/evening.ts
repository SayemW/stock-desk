// One evening's prices, in two ways. `takeAll` fetches every stock whole and holds it against what is kept. `takeEvening` has
// few requests: what is kept, a month of closes for 20 stocks at once to hold it against, and whole only those that need it.
// The answer for 20 has the volume as of soon after the close, which can be far too low hours later: nothing of the short way is to be kept.
import { isDeepStrictEqual } from "node:util";
import { download, saveHistory } from "./bulk.ts";
import { HttpError } from "./fetch.ts";
import { bulk, putRight, rawRecent, repaired } from "./yahoo.ts";
import { pack, unpack } from "./packed.ts";
import { isLarge, openOn } from "./found-splits.ts";
import { isNear, takeOpens, type AskFive } from "./opens.ts";
import { firstDifference, isCut, keepWhole, mayHavePaid, onTurn } from "../shared/catch-up.ts";
import { readCloses } from "../shared/closes.ts";
import { onNewShares, type Joined, type Stored } from "../shared/cut-join.ts";
import { besideUrl, type BesideAnswer } from "../shared/beside.ts";
import { canBe, widened, type RawBar, type RawStock } from "../shared/kept.ts";
import { closedAt, newYork, sessionBefore } from "../shared/calendar.ts";
import { KEPT } from "../shared/past-day.ts";
import { monthUrl, readSpark, SPARK_MOST, yahooName, withHead, type SparkAnswer, type SparkDay } from "../shared/spark.ts";
import type { Bar, History, Split } from "../shared/types.ts";
import { isSame } from "../shared/yahoo-chart.ts";
import { hasVolume, NOT_KNOWN } from "../shared/volume.ts";

/** Where prices come from; the tests have their own. */
export interface Source {
  month(symbols: readonly string[]): Promise<SparkAnswer>;
  /** The latest days of up to five stocks with their opens. */
  five: AskFive;
  /** Five years as Yahoo gives them, with the days that it has lost out of `stored`. */
  whole(symbol: string, stored: Stored | null): Promise<History | Joined>;
  /** With our corrections. A price far from the one before is asked about. */
  putRight(raw: History): Promise<History>;
}
const YAHOO: Source = {
  month: async (symbols) => (await (await bulk(monthUrl(symbols.map(yahooName), Date.now()))).json()) as SparkAnswer,
  five: async (names) => (await (await bulk(besideUrl(names, "range=5d&interval=1d"))).json()) as BesideAnswer,
  whole: rawRecent, putRight,
};

/** Why a stock is fetched whole. */
const REASONS = { new: "new", silent: "without an answer", differs: "with another close", behind: "days behind", cut: "without their older days", jumped: "far from the day before", paid: "with a dividend due", turn: "in their turn", all: "as many of those differed" };
type Reason = keyof typeof REASONS;

/** An unknown open is 0 where bars are shown and measured, as for a volume. */
const shown = (b: RawBar): Bar => ({ ...b, open: b.open ?? 0 });
const raw = ({ time, open, high, low, close, volume }: Bar): RawBar => ({ time, open: open || null, high, low, close, volume });
/** Fewer closes in common can't show that they are on the same shares. */
const COMMON = 5;

/** What a month of closes says of a stock that is kept: the day to add, null for none, or why it has to be fetched whole. */
function look(kept: RawStock, answer: { closes: ReadonlyMap<string, number>; day: RawBar | null; isListed: boolean }, session: string): { add: RawBar | null } | Reason {
  const bars = kept.bars.map(shown), had = new Set(bars.map((b) => b.time)), last = bars.at(-1);
  const common = bars.filter((b) => b.time < session && answer.closes.has(b.time));
  if (isCut(bars, kept.firstTrade)) return "cut";
  // Before the closes: those from before such a jump aren't read at all, as it may be a split.
  const { day } = answer, isJump = day && isLarge([...bars.filter((b) => b.time < session), { ...shown(day), open: day.close }]);
  if (isJump) return "jumped";
  if (!last || common.length < COMMON || firstDifference(common, answer.closes)) return "differs";
  // A day that nobody has is lost: that is no reason to ask for this stock alone.
  if ([...answer.closes.keys()].some((day) => day > common[0]!.time && day < session && !had.has(day))) return "behind";
  // Once the next session trades, the head is about that one: the close alone is left of this one.
  if (!day && (answer.isListed || answer.closes.has(session))) return "behind";
  // The short answer names no dividend.
  return mayHavePaid(kept.dividends, kept.whole, session) ? "paid" : { add: day };
}

/** Whether the short answer has all of a day: its price is within its range, but for Yahoo's rounding, and it has a volume. */
const isAll = ({ price, high, low, volume }: SparkDay): boolean =>
  !!high && !!low && price > 0 && price <= high * 1.01 && price >= low * 0.99 && volume !== null && volume >= 0 && hasVolume({ volume, high, low });

/**
 * The month of each stock: its closes, the session's day where the answer has all of it, and whether it lists that day. The
 * session is over, so its day is whole also where a stock last traded hours before the bell (`partial` goes by that last trade).
 */
function readMonth(given: SparkAnswer, session: string) {
  const answer = withHead(given, (at) => newYork(at).day), days = readSpark(answer), latest = new Map(answer.spark.result?.map(({ symbol, response }) => [symbol, response?.[0]?.timestamp?.at(-1)]));
  const trades = new Map(answer.spark.result?.map(({ symbol, response }) => [symbol, response?.[0]?.meta.regularMarketTime]));
  return new Map([...readCloses(answer)].map(([name, { days: times, close }]) => {
    const now = days.get(name), known = times.flatMap((time, i) => (close[i] == null ? [] : [[time, close[i]] as const]));
    const isWhole = now && newYork(now.at).day === session && isAll(now);
    const day = isWhole ? { time: session, open: null, high: Math.max(now.high!, now.price), low: Math.min(now.low!, now.price), close: now.price, volume: now.volume! } : null;
    // Listed without a price that can be, it isn't known. One that isn't listed didn't trade.
    const at = latest.get(name), isListed = at !== undefined && newYork(at * 1000).day === session;
    return [name, { closes: new Map(known.filter(([time]) => time <= session)), day: day && canBe(day) ? day : null, isListed, isBeforeBell: (trades.get(name) ?? Infinity) * 1000 < closedAt(session) }];
  }));
}

/** Stored days on the shares of today, where a split has come since: a day that Yahoo has lost can then still be put in. */
function sinceSplit(kept: RawStock | undefined, now: readonly Split[]): Bar[] {
  const known = new Set(kept?.splits.map((s) => s.date));
  return onNewShares((kept?.bars ?? []).map(shown), now.filter((s) => !known.has(s.date)));
}

/** Whether what was kept of a stock was another than what it is whole: its closes, or only its volumes. */
function differed(kept: RawStock, whole: RawStock): "closes" | "volumes" | null {
  const now = new Map(whole.bars.map((b) => [b.time, b])), both = kept.bars.flatMap((b) => (now.has(b.time) ? [[b, now.get(b.time)!] as const] : []));
  if (firstDifference(kept.bars.map(shown), new Map(whole.bars.map((b) => [b.time, b.close])))) return "closes";
  return both.some(([a, b]) => a.volume !== NOT_KNOWN && Math.abs(a.volume - b.volume) > 0.01 * b.volume) ? "volumes" : null;
}

/** Into the store of this machine: what is kept of a stock, with these days after it. */
function keep(symbol: string, { bars, splits, dividends, firstTrade }: RawStock, days: readonly RawBar[]): void {
  const all = [...bars.filter((b) => !days.some((d) => d.time === b.time)), ...days].slice(-KEPT).map(shown);
  saveHistory(repaired({ symbol, bars: all, splits, dividends, firstTradeDate: firstTrade, fetchedAt: "" }));
}

export interface Prices { whole: Map<string, RawStock>; changed: Map<string, RawBar[]> }

/** From this part of the round on whose closes differed, the round goes on through all the same evening. */
const MANY = 0.1;
/** Fewer than this can be chance. */
const SOME = 5;

/** So many questions may stay without an answer. With more of them Yahoo is out of reach, and the evening is for later. */
const UNANSWERED = 3;

/** Asks for a month, and once more in a minute. After that these stocks are asked for one by one, but not where Yahoo wants fewer questions. */
function patient(month: Source["month"]): Source["month"] {
  let unanswered = 0;
  return async (symbols) => {
    try {
      return await month(symbols).catch(() => new Promise((again) => setTimeout(again, 60_000)).then(() => month(symbols)));
    } catch (error) {
      if ((error instanceof HttpError && error.status === 429) || ++unanswered > UNANSWERED) throw error;
      return { spark: { result: [] } };
    }
  };
}

/** What the month says of each stock that is kept: its new day, or why it has to be fetched whole. */
async function lookAtAll(asked: readonly string[], session: string, kept: ReadonlyMap<string, RawStock>, month: Source["month"]) {
  const alone = new Map<string, Reason>(), changed: Prices["changed"] = new Map();
  for (let at = 0; at < asked.length; at += SPARK_MOST) {
    const some = asked.slice(at, at + SPARK_MOST), months = readMonth(await month(some), session);
    for (const symbol of some) {
      const answer = months.get(yahooName(symbol)), found = answer ? look(kept.get(symbol)!, answer, session) : "silent";
      if (typeof found === "string") alone.set(symbol, found);
      else changed.set(symbol, found.add ? [found.add] : []);
    }
  }
  return { alone, changed };
}

/** As if it had been fetched whole long ago: so it's the first in turn the next evening. */
const SOON = "2000-01-01";
/** Yahoo mends the last days. An older one that it left like that stays so, and would have its stock first in turn for good. */
const isMended = (time: string, session: string): boolean => {
  let day = session;
  for (let i = 0; i < 5; i++) day = sessionBefore(day);
  return time > day;
};

/** So many are named with what went wrong; without a connection it would be all. */
const NAMED = 20;
function sayWithout(failed: ReadonlyMap<string, string>): void {
  if (failed.size) console.log(`Not had whole: ${[...failed].slice(0, NAMED).map(([symbol, why]) => `${symbol} (${why})`).join(", ")}${failed.size > NAMED ? ` and ${failed.size - NAMED} more` : ""}`);
}

/** Fetches stocks whole, one by one, into the store of this machine and into `whole`. */
async function takeWhole(some: readonly string[], session: string, kept: ReadonlyMap<string, RawStock>, source: Source, whole: Prices["whole"]): Promise<void> {
  const failed = new Map<string, string>(), behind = new Set<string>(), ahead = new Map<string, number>();
  await download([...some], async (symbol) => {
    const before = kept.get(symbol), got = await source.whole(symbol, before ? { ...before, bars: before.bars.map(shown) } : null).catch((error: unknown) => { failed.set(symbol, (error as Error).message); throw error; });
    failed.delete(symbol);
    const isJoined = "isJoined" in got;
    if (isJoined) behind.add(symbol);
    for (const s of got.splits) if (s.date > session) ahead.set(symbol, s.ratio);
    const days = got.bars.filter((b) => b.time <= session).map((b) => widened(b)), isAsGiven = days.every((b) => got.bars.includes(b) || !isMended(b.time, session));
    const all = { ...got, bars: keepWhole(days.filter((b) => canBe(raw(b))), sinceSplit(before, got.splits)) };
    if (!all.bars.length) throw new Error("No day of it can be used");
    const right = await source.putRight(all);
    whole.set(symbol, unpack(pack({ bars: all.bars.slice(-KEPT).map(raw), splits: all.splits, dividends: all.dividends ?? [], firstTrade: all.firstTradeDate, whole: isAsGiven && !isJoined ? session : SOON })));
    return { ...right, bars: right.bars.slice(-KEPT) };
  }, { since: Infinity, progress: (done, of) => { if (done % 500 === 0 || done === of) console.log(`Whole: ${done} of ${of}`); } });
  if (behind.size) console.log(`Their last days alone came, put behind the stored ones by a listed split or the close before: ${[...behind].join(", ")}`);
  if (ahead.size) console.log(`On the shares of a split after ${session} already: ${[...ahead].map(([symbol, ratio]) => `${symbol} 1:${Number((1 / ratio).toFixed(3))}`).join(", ")}`);
  sayWithout(failed);
}

/** Holds what was kept of the stocks in their turn against what they are now. Says whether so many differ that all have to be looked at. */
function judgeRound(turn: readonly string[], kept: ReadonlyMap<string, RawStock>, whole: ReadonlyMap<string, RawStock>): boolean {
  const found = turn.filter((s) => whole.has(s)).map((s) => differed(kept.get(s)!, whole.get(s)!)), closes = found.filter((d) => d === "closes").length;
  console.log(`The round: ${found.length} stocks, of which ${closes} had other closes and ${found.filter((d) => d === "volumes").length} other volumes`);
  return closes > SOME && closes > MANY * found.length;
}

/** Yahoo lists some splits only late in the evening, so those that jumped are asked for once more. */
async function openAgain(session: string, kept: ReadonlyMap<string, RawStock>, source: Source, whole: Prices["whole"]): Promise<void> {
  const open = openOn(session);
  if (open.length) await takeWhole(open, session, kept, source, whole);
}

/** How many stocks are fetched whole for what reason. */
const reasonsOf = (alone: ReadonlyMap<string, Reason>): string => [...Map.groupBy(alone.values(), (why) => why)].map(([why, all]) => `${all.length} ${REASONS[why]}`).join(", ") || "none";

function tell(session: string, alone: ReadonlyMap<string, Reason>, { whole, changed }: Prices): void {
  const added = [...changed.values()].filter((days) => days.length).length;
  console.log(`Prices up to ${session}: the day added to ${added} stocks; ${whole.size} fetched whole: ${reasonsOf(alone)}`);
}

/** The session's day of each stock by the short answer of now, where it has all of it, and how many still name a last trade before the bell. */
async function daysNow(symbols: readonly string[], session: string, month: Source["month"]) {
  const days = new Map<string, RawBar>();
  let early = 0;
  for (let at = 0; at < symbols.length; at += SPARK_MOST) {
    const some = symbols.slice(at, at + SPARK_MOST), months = readMonth(await month(some), session);
    for (const symbol of some) {
      const { day, isBeforeBell } = months.get(yahooName(symbol)) ?? {};
      if (!day) continue;
      days.set(symbol, day);
      if (isBeforeBell) early++;
    }
  }
  return { days, early };
}

/** The closing auction reaches Yahoo about 15 minutes after the bell, for all stocks within two minutes, and changes a third of the closes. */
const SETTLED = 20 * 60_000;
const settled = async (session: string) => {
  const left = closedAt(session) + SETTLED - Date.now();
  if (left > 0) await new Promise((go) => setTimeout(go, left));
};

/**
 * Until then the closes are those of the last trades. So the short answer is asked once more: each new day gets what it says by now, and keeps its open. Gives the stocks of `whole` that have another close by now.
 */
async function settle(session: string, { whole, changed }: Prices, month: Source["month"]): Promise<string[]> {
  const { days, early } = await daysNow([...changed.keys(), ...whole.keys()], session, month), far: string[] = [];
  let moved = 0;
  for (const [symbol, now] of days) {
    const before = (changed.get(symbol) ?? whole.get(symbol)!.bars).findLast((b) => b.time === session);
    if (before?.close !== now.close) moved++;
    if (!before || !isSame(before.close, now.close)) far.push(symbol);
    if (changed.has(symbol)) changed.set(symbol, [widened({ ...now, open: before?.open ?? null })]);
  }
  console.log(`Asked once more: ${moved} of ${days.size} stocks have another close by now, ${far.length} of them by more than a rounding; ${early} still name a last trade before the bell`);
  return far.filter((symbol) => whole.has(symbol));
}

/** The opens, which take minutes, and after them the closes once more, not before they are the auction's. */
async function takeSettled(session: string, kept: ReadonlyMap<string, RawStock>, prices: Prices, source: Source): Promise<void> {
  // The round has all of its prices by now. Asking again only makes them better, so it goes on without where Yahoo refuses.
  const again = (what: () => Promise<void>) => what().catch((error: unknown) => console.log(`::warning::Not all closes could be asked for once more: ${(error as Error).message}`));
  await takeOpens(prices.changed, session, source.five, isNear);
  await settled(session);
  await again(async () => takeWhole(await settle(session, prices, source.month), session, kept, source, prices.whole));
}

type Way = "evening" | "again" | "first";
/** Some 200 on an ordinary day, for a dividend that may be due or a day that the short answer lacks. This many take six minutes. */
const MOST_ALONE = 900;

/** Only the evening itself has a round. Ends with an error where the first one would take too long. */
function turnOf(way: Way, asked: readonly string[], alone: ReadonlyMap<string, Reason>, kept: ReadonlyMap<string, RawStock>, session: string): string[] {
  if (way === "first" && alone.size > MOST_ALONE) throw new Error(`${alone.size} stocks would have to be fetched whole, too many for minutes after the bell: ${reasonsOf(alone)}`);
  return way === "evening" ? onTurn(asked.filter((s) => !alone.has(s)), new Map([...kept].map(([s, k]) => [s, k.whole])), session) : [];
}

/**
 * Brings the prices of `symbols` up to `session`: into the store of this machine, put right, and gives what the kept
 * history takes, as Yahoo has it. `kept` is what there was before, empty for none. Where the history has the session
 * already (`again`), as in the evening's second stage, only stocks without that day are asked for: some didn't trade, and some couldn't be had before.
 * `first` is for minutes after the bell: the closes are asked for again at the end, nobody's turn comes, and where many would have to be fetched whole it ends with an error.
 */
export async function takeEvening(symbols: readonly string[], session: string, kept: ReadonlyMap<string, RawStock>, way: Way = "evening", source: Source = YAHOO): Promise<Prices> {
  const asked = symbols.filter((s) => kept.has(s)), whole: Prices["whole"] = new Map();
  const month = patient(source.month), { alone, changed } = await lookAtAll(way === "again" ? asked.filter((s) => kept.get(s)!.bars.at(-1)?.time !== session) : asked, session, kept, month);
  for (const symbol of symbols) if (!kept.has(symbol)) alone.set(symbol, "new");
  const turn = turnOf(way, asked, alone, kept, session);
  for (const symbol of turn) alone.set(symbol, "turn");
  await takeWhole([...alone.keys()], session, kept, source, whole);
  if (turn.length && judgeRound(turn, kept, whole)) {
    const rest = symbols.filter((s) => !alone.has(s));
    for (const symbol of rest) alone.set(symbol, "all");
    await takeWhole(rest, session, kept, source, whole);
  }
  for (const symbol of whole.keys()) changed.delete(symbol);
  if (way === "first") await takeSettled(session, kept, { whole, changed }, { ...source, month });
  else await takeOpens(changed, session, source.five);
  // One that couldn't be had goes on with what there was of it.
  for (const symbol of asked.filter((s) => !whole.has(s))) keep(symbol, kept.get(symbol)!, changed.get(symbol) ?? []);
  await openAgain(session, kept, source, whole);
  for (const symbol of whole.keys()) changed.delete(symbol);
  tell(session, alone, { whole, changed });
  return { whole, changed };
}

/** So many days at most are written as changed ones: with more of them the stock is written whole. */
const FEW = 22;

/** The days of a stock that are new or another than those kept, where all else of it is as it was; null where it has to be written whole. */
function newDays(kept: RawStock | undefined, now: RawStock): RawBar[] | null {
  if (!kept || !isDeepStrictEqual([kept.splits, kept.dividends, kept.firstTrade], [now.splits, now.dividends, now.firstTrade])) return null;
  const all = new Map(kept.bars.map((b) => [b.time, b])), days = now.bars.filter((b) => !isDeepStrictEqual(b, all.get(b.time)));
  for (const day of days) all.set(day.time, day);
  const after = [...all.values()].sort((a, b) => a.time.localeCompare(b.time)).slice(-KEPT);
  return days.length <= FEW && isDeepStrictEqual(after, now.bars) ? days : null;
}

/**
 * As `takeEvening`, but with every stock fetched whole: volumes, dividends and splits as Yahoo has them for each by itself. What is kept
 * brings the days that Yahoo has lost and the volumes that it no longer gives, and keeps small what is written.
 */
export async function takeAll(symbols: readonly string[], session: string, kept: ReadonlyMap<string, RawStock>, source: Source = YAHOO): Promise<Prices> {
  const all: Prices["whole"] = new Map(), missing = () => symbols.filter((s) => !all.has(s));
  await takeWhole(symbols, session, kept, source, all);
  // Once more, as a single question can fail.
  if (missing().length) await takeWhole(missing(), session, kept, source, all);
  const left = missing().filter((s) => kept.has(s));
  for (const symbol of left) keep(symbol, kept.get(symbol)!, []);
  await openAgain(session, kept, source, all);
  // Whose turn it is is written whole, though nothing of it has changed: only then can the history let go of its new days.
  const turn = new Set(onTurn([...all.keys()], new Map([...kept].map(([symbol, k]) => [symbol, k.whole])), session)), whole: Prices["whole"] = new Map(), changed: Prices["changed"] = new Map();
  for (const [symbol, now] of all) {
    const days = turn.has(symbol) ? null : newDays(kept.get(symbol), now);
    if (days) changed.set(symbol, days);
    else whole.set(symbol, now);
  }
  const more = [...changed.values()].filter((some) => some.some((b) => b.time < session)).length;
  console.log(`Prices up to ${session}: ${all.size} fetched whole, ${left.length} go on as they were; ${turn.size} are written whole in their turn, ${changed.size} by their new days alone, ${more} of them with an older day mended`);
  return { whole, changed };
}
