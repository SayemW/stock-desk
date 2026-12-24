// One evening's prices with few requests: what is kept, a month of closes for 20 stocks at once to hold it against,
// and whole only those that need it. Without a history all are fetched whole, by the same way.
import { download, saveHistory } from "./bulk.ts";
import { HttpError } from "./fetch.ts";
import { bulk, putRight, rawRecent, repaired } from "./yahoo.ts";
import { pack, unpack } from "./packed.ts";
import { isLarge, openOn } from "./found-splits.ts";
import { takeOpens, type AskFive } from "./opens.ts";
import { firstDifference, keepWhole, mayHavePaid, onTurn } from "../shared/catch-up.ts";
import { readCloses } from "../shared/closes.ts";
import { besideUrl, type BesideAnswer } from "../shared/beside.ts";
import { canBe, widened, type RawBar, type RawStock } from "../shared/kept.ts";
import { newYork, sessionBefore } from "../shared/calendar.ts";
import { KEPT } from "../shared/past-day.ts";
import { monthUrl, readSpark, SPARK_MOST, yahooName, withHead, type SparkAnswer, type SparkDay } from "../shared/spark.ts";
import type { Bar, History, Split } from "../shared/types.ts";
import { hasVolume } from "../shared/volume.ts";

/** Where prices come from; the tests have their own. */
export interface Source {
  month(symbols: readonly string[]): Promise<SparkAnswer>;
  /** The latest days of up to five stocks with their opens. */
  five: AskFive;
  /** Five years as Yahoo gives them, with the days that it has lost out of `stored`. */
  whole(symbol: string, stored: readonly Bar[]): Promise<History>;
  /** With our corrections. A price far from the one before is asked about. */
  putRight(raw: History): Promise<History>;
}
const YAHOO: Source = {
  month: async (symbols) => (await (await bulk(monthUrl(symbols.map(yahooName), Date.now()))).json()) as SparkAnswer,
  five: async (names) => (await (await bulk(besideUrl(names, "range=5d&interval=1d"))).json()) as BesideAnswer,
  whole: rawRecent, putRight,
};

/** Why a stock is fetched whole. */
const REASONS = { new: "new", silent: "without an answer", differs: "with another close", behind: "days behind", jumped: "far from the day before", paid: "with a dividend due", turn: "in their turn", all: "as many of those differed" };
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
  return new Map([...readCloses(answer)].map(([name, { days: times, close }]) => {
    const now = days.get(name), known = times.flatMap((time, i) => (close[i] == null ? [] : [[time, close[i]] as const]));
    const isWhole = now && newYork(now.at).day === session && isAll(now);
    const day = isWhole ? { time: session, open: null, high: Math.max(now.high!, now.price), low: Math.min(now.low!, now.price), close: now.price, volume: now.volume! } : null;
    // Listed without a price that can be, it isn't known. One that isn't listed didn't trade.
    const at = latest.get(name), isListed = at !== undefined && newYork(at * 1000).day === session;
    return [name, { closes: new Map(known.filter(([time]) => time <= session)), day: day && canBe(day) ? day : null, isListed }];
  }));
}

/** Stored days on the shares of today, where a split has come since: a day that Yahoo has lost can then still be put in. */
function sinceSplit(kept: RawStock | undefined, now: readonly Split[]): Bar[] {
  const known = new Set(kept?.splits.map((s) => s.date)), later = now.filter((s) => !known.has(s.date));
  return (kept?.bars ?? []).map(shown).map((b) => {
    const by = later.reduce((product, s) => (s.date > b.time ? product * s.ratio : product), 1);
    return by === 1 ? b : { ...b, open: b.open / by, high: b.high / by, low: b.low / by, close: b.close / by, volume: Math.round(b.volume * by) };
  });
}

/** Whether what was kept of a stock was another than what it is whole: its closes, or only its volumes. */
function differed(kept: RawStock, whole: RawStock): "closes" | "volumes" | null {
  const now = new Map(whole.bars.map((b) => [b.time, b])), both = kept.bars.flatMap((b) => (now.has(b.time) ? [[b, now.get(b.time)!] as const] : []));
  if (firstDifference(kept.bars.map(shown), new Map(whole.bars.map((b) => [b.time, b.close])))) return "closes";
  return both.some(([a, b]) => Math.abs(a.volume - b.volume) > 0.01 * b.volume) ? "volumes" : null;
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

/**
 * Asks for a month, and once more in a minute. After that these stocks are asked for one by one, but not where Yahoo wants fewer questions.
 * With `isSecond` the evening has its prices already, and doesn't end for a second look: no more is asked then.
 */
function patient(month: Source["month"], isSecond: boolean): Source["month"] {
  let unanswered = 0, isOver = false;
  return async (symbols) => {
    if (isOver) return { spark: { result: [] } };
    try {
      return await month(symbols).catch(() => new Promise((again) => setTimeout(again, 60_000)).then(() => month(symbols)));
    } catch (error) {
      if ((error instanceof HttpError && error.status === 429) || ++unanswered > UNANSWERED) {
        if (!isSecond) throw error;
        console.log(`The second look ended: ${(error as Error).message}`);
        isOver = true;
      }
      return { spark: { result: [] } };
    }
  };
}

/**
 * What a second look says of a stock that has the session's day since the first stage: Yahoo goes on mending the close and the volume for
 * some hours. Null where nothing is to be done; whole only where its older closes have changed, as by a split heard of since.
 */
function again(had: RawBar, found: { add: RawBar | null } | Reason): { add: RawBar } | "differs" | null {
  if (typeof found === "string") return found === "differs" ? found : null;
  const { add } = found;
  if (!add) return null;
  // The short answer has fewer digits for a price under a dollar.
  const isNear = (["high", "low", "close"] as const).every((key) => Math.abs(add[key] - had[key]) < 0.0051);
  // On another price, the open is asked for anew too.
  if (!isNear || had.open === null) return { add };
  return add.volume === had.volume ? null : { add: { ...had, volume: add.volume } };
}

/** What there is to do for one stock, by the month that came of it; null for nothing. */
function found(kept: RawStock, answer: Parameters<typeof look>[1] | undefined, session: string) {
  const first = answer ? look(kept, answer, session) : "silent", last = kept.bars.at(-1);
  return last?.time === session ? again(last, first) : first;
}

/** What the month says of each stock that is kept: its new day, or why it has to be fetched whole. */
async function lookAtAll(asked: readonly string[], session: string, kept: ReadonlyMap<string, RawStock>, month: Source["month"]) {
  const alone = new Map<string, Reason>(), changed: Prices["changed"] = new Map();
  for (let at = 0; at < asked.length; at += SPARK_MOST) {
    const some = asked.slice(at, at + SPARK_MOST), months = readMonth(await month(some), session);
    for (const symbol of some) {
      const its = found(kept.get(symbol)!, months.get(yahooName(symbol)), session);
      if (typeof its === "string") alone.set(symbol, its);
      else if (its) changed.set(symbol, its.add ? [its.add] : []);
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

/** Fetches stocks whole, one by one, into the store of this machine and into `whole`. */
async function takeWhole(some: readonly string[], session: string, kept: ReadonlyMap<string, RawStock>, source: Source, whole: Prices["whole"]): Promise<void> {
  await download([...some], async (symbol) => {
    const before = kept.get(symbol), got = await source.whole(symbol, before?.bars.map(shown) ?? []);
    const days = got.bars.filter((b) => b.time <= session).map((b) => widened(b)), isAsGiven = days.every((b) => got.bars.includes(b) || !isMended(b.time, session));
    const all = { ...got, bars: keepWhole(days.filter((b) => canBe(raw(b))), sinceSplit(before, got.splits)) };
    if (!all.bars.length) throw new Error("No day of it can be used");
    const right = await source.putRight(all);
    whole.set(symbol, unpack(pack({ bars: all.bars.slice(-KEPT).map(raw), splits: all.splits, dividends: all.dividends ?? [], firstTrade: all.firstTradeDate, whole: isAsGiven ? session : SOON })));
    return { ...right, bars: right.bars.slice(-KEPT) };
  }, { since: Infinity, progress: (done, of) => { if (done % 500 === 0 || done === of) console.log(`Whole: ${done} of ${of}`); } });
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

function tell(session: string, alone: ReadonlyMap<string, Reason>, { whole, changed }: Prices): void {
  const counts = Map.groupBy(alone.values(), (why) => why), added = [...changed.values()].filter((days) => days.length).length;
  console.log(`Prices up to ${session}: the day added to ${added} stocks; ${whole.size} fetched whole: ${[...counts].map(([why, all]) => `${all.length} ${REASONS[why]}`).join(", ") || "none"}`);
}

/**
 * Brings the prices of `symbols` up to `session`: into the store of this machine, put right, and gives what the kept
 * history takes, as Yahoo has it. `kept` is what there was before, empty for none. Where the history has the session
 * already (`isThere`), as in the evening's second stage, only what Yahoo has mended since is taken, and the stocks without that day, whole: some didn't
 * trade, and some couldn't be had before.
 */
export async function takeEvening(symbols: readonly string[], session: string, kept: ReadonlyMap<string, RawStock>, isThere = false, source: Source = YAHOO): Promise<Prices> {
  const asked = symbols.filter((s) => kept.has(s)), whole: Prices["whole"] = new Map();
  const { alone, changed } = await lookAtAll(asked, session, kept, patient(source.month, isThere));
  for (const symbol of symbols) if (!kept.has(symbol)) alone.set(symbol, "new");
  const turn = isThere ? [] : onTurn(asked.filter((s) => !alone.has(s)), new Map([...kept].map(([s, k]) => [s, k.whole])), session);
  for (const symbol of turn) alone.set(symbol, "turn");
  await takeWhole([...alone.keys()], session, kept, source, whole);
  if (turn.length && judgeRound(turn, kept, whole)) {
    const rest = symbols.filter((s) => !alone.has(s));
    for (const symbol of rest) alone.set(symbol, "all");
    await takeWhole(rest, session, kept, source, whole);
  }
  for (const symbol of whole.keys()) changed.delete(symbol);
  await takeOpens(changed, session, source.five);
  // One that couldn't be had goes on with what there was of it.
  for (const symbol of asked.filter((s) => !whole.has(s))) keep(symbol, kept.get(symbol)!, changed.get(symbol) ?? []);
  await openAgain(session, kept, source, whole);
  for (const symbol of whole.keys()) changed.delete(symbol);
  tell(session, alone, { whole, changed });
  return { whole, changed };
}
