// The latest price outside regular trading of each stock that was open, from the server's answers and from
// Yahoo's stream: the newest counts, wherever it's from.
import { isLater, stillOutside, type Outside } from "../shared/outside-hours.ts";

const latest = new Map<string, Outside>();

export function keepOutside(next: Outside) {
  const had = latest.get(next.symbol);
  if (!had || isLater(next, had)) latest.set(next.symbol, next);
}

/** Null where there is none, or regular trading has begun since. */
export function outsideNow(symbol: string, now: number): Outside | null {
  const found = latest.get(symbol);
  return found && stillOutside(found, now) ? found : null;
}
