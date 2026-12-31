// What a results release calls adjusted earnings per share, and can't be.
import type { Pair } from "./release-eps.ts";

interface Reading {
  pair: Pair;
  /** The row's own. */
  label: string;
}

/** An adjusted figure over $20 and this many times the official one is a sum in millions, or a number of shares. */
const LARGE = 20, TIMES = 20;
/** Of a row that only names a loss, two figures without a sign are losses all the same, or it has become a profit: nobody can tell. */
const isUnsignedLoss = ({ pair, label }: Reading) =>
  /\bloss\b/i.test(label) && !/\bincome\b|\bearnings\b|\bprofit\b|\(loss/i.test(label) && pair.now! > 0 && (pair.before ?? 1) > 0;

/** `answer`, or why it's hardly earnings per share as they are. */
export function perShareOnly(answer: string | Reading, official: number | null): string | Reading {
  if (typeof answer === "string") return answer;
  const size = Math.abs(answer.pair.now ?? 0);
  if (size > LARGE && official !== null && size > TIMES * Math.abs(official)) return "not sure: its adjusted figure is many times the official one";
  return isUnsignedLoss(answer) ? "not sure: a loss without its sign" : answer;
}
