// The latest price outside regular trading of each stock that was open, from the server's answers and from
// Yahoo's stream: the newest counts, wherever it's from.
import { isLater, isSplitApart, stillOutside, type Outside } from "../shared/outside-hours.ts";

const latest = new Map<string, Outside>();

export function keepOutside(next: Outside) {
  const had = latest.get(next.symbol);
  if (!had || isLater(next, had)) latest.set(next.symbol, next);
}

/** Null where there is none, regular trading has begun since, or its own close is on other shares than `close`, the page's; and before the bell where both may still be on those of before a split (`wasCut`). */
export function outsideNow(symbol: string, now: number, close: number, wasCut?: boolean): Outside | null {
  const found = latest.get(symbol);
  return found && stillOutside(found, now) && !isSplitApart(found, close) && !(wasCut && found.when !== "after") ? found : null;
}
