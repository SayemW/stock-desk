// The final volume of each stock's newest days, for the app at home. The evening's is shown as it comes, and can still change
// until the next morning. The short form that brings it is about the newest day alone, so from then on each stock is asked
// for by itself once, when everything else is there: also on a later day, where the app was closed that morning.
import { barsOf, isNone, keptPrices } from "./bulk.ts";
import { dueSession, isFinal, noteFinal, takeEach } from "./catch-up.ts";
import { db } from "./db.ts";
import { updatedHistory } from "./yahoo.ts";
import { mendedSession } from "../shared/catch-up.ts";
import type { History } from "../shared/types.ts";

/** So many are asked first, and so many at a time after that. */
const FIRST = 20, MORE = 100;
/** With fewer than this part of them it's left for the next look: Yahoo has no whole answers just now. */
const ENOUGH = 0.25;
/** After so many the table and the ratings take them in. */
const STEP = 1000;

interface Steps {
  /** Some more are there. */
  some?(): void;
  /** After each part, before the next is asked for: what mustn't wait until all are there. */
  between?(): Promise<void>;
  month?(symbol: string): Promise<History>;
  now?(): number;
}

/** The stocks with prices that were not asked for since the volumes of `day` are final. */
const OPEN = db.prepare("SELECT symbol FROM prices LEFT JOIN final_volumes USING (symbol) WHERE outcome = 'ok' AND bars IS NOT NULL AND coalesce(day, '') < ?");
const openOn = (day: string) => new Set(OPEN.all(day).map((r) => String(r.symbol)));
const FETCHED = db.prepare("SELECT fetched_at FROM prices WHERE symbol = ?");
const STAYS = db.prepare("UPDATE prices SET outcome = 'ok', fetched_at = ? WHERE symbol = ? AND outcome = 'failed'");

/** Those that came to nothing since the app was started: they go last. */
const failed = new Set<string>();

/**
 * Asks for each of them. Its price is there already, so whatever goes wrong, that stays: it neither counts as failed nor as
 * fetched now, by which one from right after the close would pass for final. A day still trading is left out, or the
 * ratings of all stocks would move on to it.
 */
async function ask(symbols: readonly string[], month: NonNullable<Steps["month"]>, now: number): Promise<void> {
  const careful = async (symbol: string) => {
    failed.add(symbol);
    const last = barsOf(symbol).findLast((b) => !b.partial)?.time ?? "", got = await month(symbol).catch((error: unknown) => {
      if (!isNone(error)) throw error;
      // There's nothing to wait for.
      noteFinal(symbol, now);
      throw new Error("Nothing came of it", { cause: error });
    });
    const bars = got.bars.filter((b) => !b.partial);
    if ((bars.at(-1)?.time ?? "") < last) throw new Error("Its newest day didn't come");
    failed.delete(symbol);
    return { ...got, bars };
  }, fetched = symbols.map((symbol) => [Number(FETCHED.get(symbol)?.fetched_at ?? 0), symbol] as const);
  await takeEach(symbols, new Set(), { whole: careful, month: careful, now }).finally(() => { for (const one of fetched) STAYS.run(...one); });
}

/**
 * Asks for the final volumes of `symbols` in their order, those that failed before last. It ends where Yahoo has few of them,
 * or when a new session is due, and the next look goes on from there. Says for how many it got them.
 */
export async function settleVolumes(symbols: readonly string[], { some, between, month = (symbol) => updatedHistory(symbol, keptPrices(symbol)), now = Date.now }: Steps = {}): Promise<number> {
  const due = dueSession(now()), day = mendedSession(now());
  if (!isFinal(due, now())) return 0;
  const before = openOn(day), open = symbols.filter((s) => before.has(s)), queue = [...open.filter((s) => !failed.has(s)), ...open.filter((s) => failed.has(s))];
  let got = 0, told = 0;
  const tell = (least: number) => {
    if (got - told < least) return;
    told = got;
    some?.();
  };
  for (let at = 0, size = FIRST; at < queue.length && dueSession(now()) === due; at += size, size = MORE) {
    const part = queue.slice(at, at + size), settled = () => { const left = openOn(day); return part.filter((s) => !left.has(s)).length; };
    await ask(part, month, now()).catch((error: unknown) => { got += settled(); tell(1); throw error; });
    const had = settled();
    got += had;
    tell(STEP);
    if (had < ENOUGH * part.length) break;
    await between?.();
  }
  if (queue.length) console.log(`Final volumes up to ${day}: ${got} of ${queue.length} stocks that were without.`);
  return got;
}
