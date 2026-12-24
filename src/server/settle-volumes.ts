// The settled volume of each stock's newest days, for the app at home. The short form that brings the evening's prices has the
// volume only as it was soon after the close, so each stock is asked for by itself, once everything else is there.
import { barsOf, isNone, keptPrices } from "./bulk.ts";
import { dueSession, isFinal, takeEach } from "./catch-up.ts";
import { db } from "./db.ts";
import { giveWay } from "./give-way.ts";
import { updatedHistory } from "./yahoo.ts";
import { newYork } from "../shared/calendar.ts";
import { lastSessions } from "../shared/catch-up.ts";
import type { History } from "../shared/types.ts";
import { NOT_KNOWN } from "../shared/volume.ts";

/** So many are asked first, and so many at a time after that. */
const FIRST = 20, MORE = 100;
/** For some hours of the night Yahoo itself has no more for about half of the stocks. With fewer than this part of them it's left for the next look. */
const ENOUGH = 0.25;
/** After so many the table and the ratings take them in. */
const STEP = 1000;

interface Steps {
  /** Some more are there. */
  some?(): void;
  month?(symbol: string): Promise<History>;
  now?(): number;
}

const TAIL = db.prepare("SELECT substr(bars, -3000) LIKE '%\"volume\":' || ? || '%' AS has FROM prices WHERE symbol = ? AND outcome = 'ok'");
/** Whether a day of the last weeks has its volume still to come. */
const isOpen = (symbol: string, from: string): boolean =>
  !!TAIL.get(String(NOT_KNOWN), symbol)?.has && barsOf(symbol).some((b) => b.volume === NOT_KNOWN && b.time >= from);

/** Those asked for by themselves today. */
const askedOn = (day: string) => new Set(db.prepare("SELECT symbol FROM fetched WHERE events >= ?").all(day).map((r) => String(r.symbol)));
const FETCHED = db.prepare("SELECT fetched_at FROM prices WHERE symbol = ?");
const STAYS = db.prepare("UPDATE prices SET outcome = 'ok', fetched_at = ? WHERE symbol = ? AND outcome = 'failed'");

/**
 * Asks for each of them. Its price is there already, so whatever goes wrong, that stays: it neither counts as failed nor as
 * fetched now, by which one from right after the close would pass for final. A day still trading is left out, or the
 * ratings of all stocks would move on to it.
 */
async function ask(symbols: readonly string[], month: NonNullable<Steps["month"]>, now: number): Promise<void> {
  const careful = async (symbol: string) => {
    const last = barsOf(symbol).findLast((b) => !b.partial)!, got = await month(symbol).catch((error: unknown) => { throw isNone(error) ? new Error("Nothing came of it", { cause: error }) : error; });
    const bars = got.bars.filter((b) => !b.partial);
    if ((bars.at(-1)?.time ?? "") < last.time) throw new Error("Its newest day didn't come");
    return { ...got, bars };
  }, fetched = symbols.map((symbol) => [Number(FETCHED.get(symbol)?.fetched_at ?? 0), symbol] as const);
  await takeEach(symbols, new Set(), { whole: careful, month: careful, now }).finally(() => { for (const one of fetched) STAYS.run(...one); });
}

/**
 * Asks for the volumes that are still to come, of `symbols` in their order, those not asked for today first. It ends where
 * Yahoo has few of them, or when a new session is due, and the next look goes on from there. Says for how many it got them.
 */
export async function settleVolumes(symbols: readonly string[], { some, month = (symbol) => updatedHistory(symbol, keptPrices(symbol)), now = Date.now }: Steps = {}): Promise<number> {
  const due = dueSession(now()), from = lastSessions(due)[0]!, pause = giveWay(), open: string[] = [];
  if (!isFinal(due, now())) return 0;
  for (const symbol of symbols) {
    if (isOpen(symbol, from)) open.push(symbol);
    await pause();
  }
  const before = askedOn(newYork(now()).day);
  let got = 0, told = 0;
  const tell = (least: number) => {
    if (got - told < least) return;
    told = got;
    some?.();
  };
  for (const queue of [open.filter((s) => !before.has(s)), open.filter((s) => before.has(s))]) {
    for (let at = 0, size = FIRST; at < queue.length && dueSession(now()) === due; at += size, size = MORE) {
      const part = queue.slice(at, at + size);
      await ask(part, month, now()).catch((error: unknown) => { got += part.filter((s) => !isOpen(s, from)).length; tell(1); throw error; });
      const settled = part.filter((s) => !isOpen(s, from)).length;
      got += settled;
      tell(STEP);
      if (settled < ENOUGH * part.length) return said(got, open.length);
    }
  }
  return said(got, open.length);
}

function said(got: number, of: number): number {
  if (of) console.log(`Settled volumes: ${got} of ${of} stocks that were without.`);
  return got;
}
