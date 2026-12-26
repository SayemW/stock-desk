// Days on which a price more or less doubled or halved: whether that was a split that Yahoo doesn't list yet, a
// real move, or neither can be told. Only until the next session does Yahoo give the close before such a day on
// the new share count, so what was found then is remembered, and goes with the day's release.
import { lastClosedSession, sessionBefore } from "../shared/calendar.ts";
import { splitSince } from "../shared/live.ts";
import { isAhead } from "../shared/ticks.ts";
import { median } from "../shared/split-repair.ts";
import type { Bar, History } from "../shared/types.ts";
import { hasVolume } from "../shared/volume.ts";
import { db } from "./db.ts";

db.exec(`CREATE TABLE IF NOT EXISTS found_splits
  (symbol TEXT NOT NULL, date TEXT NOT NULL, ratio REAL NOT NULL, jump REAL NOT NULL, PRIMARY KEY (symbol, date));
CREATE TABLE IF NOT EXISTS open_jumps
  (symbol TEXT NOT NULL, date TEXT NOT NULL, jump REAL NOT NULL, until TEXT NOT NULL, PRIMARY KEY (symbol, date))`);
if (!db.prepare("SELECT 1 FROM pragma_table_info('found_splits') WHERE name = 'ahead'").get()) db.exec("ALTER TABLE found_splits ADD COLUMN ahead INTEGER NOT NULL DEFAULT 0");

/** A little less than double: on the day of a 2:1 split the stock moves too. */
const LARGE = Math.log(1.8);
/** How far, as a logarithm, the jump in the prices may be from the ratio: a stock can double or halve on such a day, and more. */
const FITS = Math.log(4);
/** The two closes are the same within this: Yahoo rounds low prices. */
const SAME = Math.log(1.03);
/** Sessions of volume before the day. */
const WEEK = 5;
/** Within so many days Yahoo has listed a split that came late. After that, a rise which it confirms is taken as one, and so is a jump it said nothing about. */
const LATE = 7;
const EVER = "9999-12-31", REAL = "";

/** `jump` is the day's open over the close before it, as Yahoo has them: with another one, Yahoo has put its prices right. */
interface Jump { symbol: string; date: string; jump: number }
/** `isAhead`: the split is still to come, and Yahoo had put the days before on its shares already. So it's for those prices alone. */
interface FoundSplit extends Jump { ratio: number; isAhead?: true }
/** Unexplained up to the day `until`; REAL for a move that Yahoo confirmed. */
interface OpenJump extends Jump { until: string }
/** What goes with the release. No prices, only how many times one is another. */
export interface Found { splits: FoundSplit[]; open: OpenJump[] }

const splitOf = (row: Record<string, unknown>): FoundSplit =>
  ({ symbol: String(row.symbol), date: String(row.date), ratio: Number(row.ratio), jump: Number(row.jump), ...(row.ahead ? { isAhead: true } : {}) });
/** Those of a stock, as rows for `corrected`. */
export const foundSplits = (symbol: string) => db.prepare("SELECT * FROM found_splits WHERE symbol = ?").all(symbol).map(splitOf);

const symbolsOn = (from: string) => (day: string) =>
  db.prepare(`SELECT symbol FROM ${from} AND date = ? ORDER BY symbol`).all(day).map((row) => String(row.symbol));
/** The symbols with a split found on a day, and those with a jump that nothing explains. */
export const foundOn = symbolsOn("found_splits WHERE true"), openOn = symbolsOn("open_jumps WHERE until >= date");

/** Two looks at the same jump: Yahoo corrects an opening price by a little. */
const isSame = (a: number, b: number) => Math.abs(a / b - 1) < 0.02;
const jumpInto = (bars: readonly Bar[], i: number) => bars[i]!.open / bars[i - 1]!.close;

/** The first of the days that can be compared: after a jump that nothing explains there is no telling what the older prices are worth. */
export function openSince(symbol: string, bars: readonly Bar[]): string | null {
  const last = bars.at(-1)?.time ?? "";
  const rows = db.prepare("SELECT date, jump FROM open_jumps WHERE symbol = ? AND until >= ? ORDER BY date DESC").all(symbol, last);
  return rows.map((row) => ({ date: String(row.date), at: bars.findIndex((b) => b.time === row.date), jump: Number(row.jump) }))
    .find(({ at, jump }) => at > 0 && isSame(jumpInto(bars, at), jump))?.date ?? null;
}

/** Whether the latest day's price, at its open or its close, is far from the close before. */
export function isLarge(bars: readonly Bar[]): boolean {
  const last = bars.at(-1), before = bars.at(-2);
  return !!last && !!before && [last.open, last.close].some((x) => Math.abs(Math.log(x / before.close)) >= LARGE);
}

/** What Yahoo's answer for the latest day alone says: the close before it, and the day's volume so far as its head has that. */
export interface DayAsked { close: number; volume: number | null }

/**
 * A real rise of that size comes with more trades than usual. One that doesn't looks like a split that Yahoo hasn't heard of.
 * Where the day's volume isn't known, `least` of it is: too low, but what is much even so is much.
 */
function isCalmRise(bars: readonly Bar[], least: number | null): boolean {
  const last = bars.at(-1)!, volume = hasVolume(last) ? last.volume : least, rise = Math.log(Math.max(last.open, last.close) / bars.at(-2)!.close);
  const usual = median(bars.slice(-1 - WEEK, -1).map((b) => b.volume).filter((v) => v > 0));
  return rise >= LARGE && (!usual || volume === null || volume <= usual * Math.exp(rise / 2));
}

/** How many of the days' prices before make one of the new, by the close before that Yahoo gives; null where that's no split. */
function sharesBy(before: number, close: number, jump: number): number | null {
  const whole = splitSince(before, close), times = close / before;
  // Only a reverse split raises the close before, so there any ratio will do, such as 1000 for 266.
  const shares = whole >= 1.9 || whole <= 1 / 1.9 ? whole : times >= 1.9 ? times : null;
  return shares && Math.abs(Math.log(jump / shares)) <= FITS ? shares : null;
}

/** Whether an earlier look, here or by the build, met this jump. */
const isKnown = (symbol: string, day: string, jump: number) =>
  db.prepare("SELECT jump FROM open_jumps WHERE symbol = ?1 AND date = ?2 UNION ALL SELECT jump FROM found_splits WHERE symbol = ?1 AND date = ?2")
    .all(symbol, day).some((row) => isSame(Number(row.jump), jump));

const weekAfter = (day: string) => new Date(Date.parse(day) + LATE * 86_400_000).toISOString().slice(0, 10);

/**
 * For prices as Yahoo gave them, with a large jump on their latest day: remembers whether it's a split,
 * real or unexplained. `ask` asks Yahoo for that day alone.
 * True if anything was found or is unexplained.
 */
export async function judgeJump({ symbol, bars, splits }: History, ask: () => Promise<DayAsked | null>, now = Date.now()): Promise<boolean> {
  const last = bars.at(-1), before = bars.at(-2);
  if (!last || !before || last.partial || last.time !== lastClosedSession(now)) return false;
  const asked = await ask(), close = asked?.close, jump = Number(jumpInto(bars, bars.length - 1).toPrecision(3));
  const forget = () => db.prepare("DELETE FROM open_jumps WHERE symbol = ? AND date = ?").run(symbol, last.time);
  const open = (until: string) => {
    db.prepare("INSERT OR REPLACE INTO open_jumps VALUES (?, ?, ?, ?)").run(symbol, last.time, jump, until);
    return until !== REAL;
  };
  // Without an answer, as once the next session has begun, what was found before holds. Otherwise it's asked again while the day is the latest.
  if (!close) return !isKnown(symbol, last.time, jump) && open(weekAfter(last.time));
  if (Math.abs(Math.log(close / before.close)) < SAME) return open(isCalmRise(bars, asked!.volume) ? weekAfter(last.time) : REAL);
  // With a day missing between, the two closes are of different days, and a ratio would be wrong.
  if (before.time !== sessionBefore(last.time)) return open(close > 1.9 * before.close ? EVER : weekAfter(last.time));
  const shares = sharesBy(before.close, close, jump);
  if (!shares) return open(EVER);
  forget();
  // A later look the same evening may find a corrected opening price, and so another jump.
  db.prepare("INSERT OR REPLACE INTO found_splits VALUES (?, ?, ?, ?, ?)").run(symbol, last.time, 1 / shares, jump, Number(isAhead(bars.slice(0, -1), splits, shares)));
  return true;
}

/** Real moves and what is long explained go along for some days only. */
export const allFound = (): Found => ({
  splits: db.prepare("SELECT * FROM found_splits ORDER BY symbol, date").all().map(splitOf),
  open: db.prepare(`SELECT symbol, date, jump, until FROM open_jumps
    WHERE max(until, date) >= (SELECT date(max(date), '-${LATE} days') FROM open_jumps) ORDER BY symbol, date`).all() as unknown as OpenJump[],
});

/** Adds what a release has found: a computer that wasn't on that evening can't find it any more. */
export function takeFound(found: Partial<Found> | undefined): void {
  const isJump = (x: Jump) => typeof x.symbol === "string" && /^\d{4}-\d\d-\d\d$/.test(x.date) && x.jump > 0;
  const split = db.prepare("INSERT OR IGNORE INTO found_splits VALUES (?, ?, ?, ?, ?)"), open = db.prepare("INSERT OR IGNORE INTO open_jumps VALUES (?, ?, ?, ?)");
  for (const s of found?.splits ?? []) if (isJump(s) && s.ratio > 0) split.run(s.symbol, s.date, s.ratio, s.jump, Number(s.isAhead === true));
  for (const o of found?.open ?? []) if (isJump(o) && typeof o.until === "string") open.run(o.symbol, o.date, o.jump, o.until);
}
