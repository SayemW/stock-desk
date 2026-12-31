// The new day's open, which the short answer for 20 stocks doesn't have: five stocks at a time out of Yahoo's daily prices.
import { HttpError } from "./fetch.ts";
import { BESIDE, readBeside, type Beside, type BesideAnswer } from "../shared/beside.ts";
import { newYork } from "../shared/calendar.ts";
import { canBe, widened, type RawBar } from "../shared/kept.ts";
import { yahooName } from "../shared/spark.ts";
import { isSame } from "../shared/yahoo-chart.ts";

/** Asks for the latest days of up to five stocks, by Yahoo's symbols. */
export type AskFive = (names: readonly string[]) => Promise<BesideAnswer>;

/**
 * For some hours of the night the longer answer lacks the latest close, too. It's the known one then, and the day's range has
 * to be the known one as well, but for Yahoo's rounding: that says that both are on the same shares.
 */
function withKnown(answer: BesideAnswer, session: string, known: ReadonlyMap<string, RawBar>): BesideAnswer {
  const result = answer.chart.result?.[0], last = result?.timestamp?.at(-1);
  if (!result?.comparisons || !last || newYork(last * 1000).day !== session) return answer;
  return { chart: { result: [{ ...result, comparisons: result.comparisons.map((its) => {
    const day = known.get(its.symbol), high = its.high?.at(-1), low = its.low?.at(-1);
    if (!day || !its.close || its.close.at(-1) != null || !high || !low) return its;
    const isIts = isSame(Math.max(high, day.close), day.high) && isSame(Math.min(low, day.close), day.low);
    return isIts ? { ...its, close: its.close.with(-1, day.close) } : its;
  }) }] } };
}

/**
 * `day` as the longer answer has it, with its open: the range is that of the same day at another moment, and a price under
 * a dollar has more digits there. As it was where the closes don't agree, or that can't be: they may be on different shares.
 */
function withOpen(day: RawBar, found: Beside | undefined, agree: Agree): RawBar {
  const its = found?.entries.findLast((e) => newYork(e.at * 1000).day === day.time);
  if (!its?.open || !agree(its.close, day.close)) return day;
  const { open, high, low, close } = its, all = widened({ ...day, open, high, low, close });
  return canBe(all) && open <= all.high && open >= all.low ? all : day;
}

type Agree = (one: number, other: number) => boolean;
/** For minutes after the bell, when the closes still move: by less than the smallest split there is, 21 for 20. */
export const isNear: Agree = (one, other) => isSame(one, other) || Math.abs(one / other - 1) < 0.04;

/** So many questions in a row may stay without an answer. */
const UNANSWERED = 3;

/** So many without an open are named: after a stop it can be thousands. */
const NAMED = 20;

/** Asks for five at a time, and gives why it stopped, if it did: Yahoo wants fewer questions, or doesn't answer. */
async function askAll(symbols: readonly string[], ask: (some: readonly string[]) => Promise<BesideAnswer>, take: (symbol: string, found: Beside | undefined) => void): Promise<string | null> {
  let unanswered = 0;
  for (let at = 0; at < symbols.length; at += BESIDE) {
    const some = symbols.slice(at, at + BESIDE);
    try {
      const found = readBeside(await ask(some));
      for (const symbol of some) take(symbol, found.get(yahooName(symbol)));
      unanswered = 0;
    } catch (error) {
      if ((error instanceof HttpError && error.status === 429) || ++unanswered > UNANSWERED) return (error as Error).message;
    }
  }
  return null;
}

/**
 * Puts the open into each new day in `changed`. A day goes without where it can't be had, and it isn't shown then: an
 * evening doesn't end for it. `agree`: how close the answer's close has to be to the known one.
 */
export async function takeOpens(changed: Map<string, RawBar[]>, session: string, ask: AskFive, agree = isSame): Promise<void> {
  const open = [...changed].flatMap(([symbol, days]) => (days.at(-1)?.time === session && !days.at(-1)!.open ? [symbol] : []));
  if (!open.length) return;
  const five = async (some: readonly string[]) => withKnown(await ask(some.map(yahooName)), session, new Map(some.map((s) => [yahooName(s), changed.get(s)!.at(-1)!])));
  const why = await askAll(open, five, (symbol, found) => {
    const days = changed.get(symbol)!;
    changed.set(symbol, [...days.slice(0, -1), withOpen(days.at(-1)!, found, agree)]);
  });
  const without = open.filter((symbol) => !changed.get(symbol)!.at(-1)!.open), more = without.length - NAMED;
  const named = without.length ? `; none for ${without.slice(0, NAMED).join(", ")}${more > 0 ? ` and ${more} more` : ""}` : "";
  console.log(`Opens: ${open.length - without.length} of ${open.length}${named}${why ? `; no more were asked for: ${why}` : ""}`);
}
