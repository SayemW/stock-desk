// Recent answers are kept, so that going back and forth between stocks is immediate.
import type { History } from "../shared/types.ts";
import { api } from "./api.ts";

const FRESH = 5 * 60_000;
const kept = new Map<string, { at: number; answer: Promise<unknown> }>();

export const enc = encodeURIComponent;

export function get<T>(path: string): Promise<T> {
  const hit = kept.get(path);
  if (hit && Date.now() - hit.at < FRESH) return hit.answer as Promise<T>;
  const answer = api<T>(path);
  kept.set(path, { at: Date.now(), answer });
  answer.catch(() => kept.delete(path));
  return answer;
}

export const getHistory = (symbol: string) => get<History>(`history/${enc(symbol)}`);

/** The S&P 500; null if it can't be had, which only costs what is compared with it. */
export const getIndex = () => getHistory("^GSPC").catch(() => null);
