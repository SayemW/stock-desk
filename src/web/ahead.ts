// Fetching stocks before they're opened: those next to the open one, and what the pointer rests on.
import { MOST_AT_ONCE } from "../shared/several.ts";

/** How many in the direction one moves, and how many behind. A list no longer than `whole` is fetched to the end. */
export interface Reach { ahead: number; behind: number; whole: number }

/** The stocks likely to be opened next, the likeliest first. The table's end leads to its beginning, as with the arrow keys. */
export function likely(order: readonly string[], open: string, by: number, { ahead, behind, whole }: Reach): string[] {
  const at = order.indexOf(open), count = order.length, to = by < 0 ? -1 : 1;
  if (at < 0) return order.slice(0, count <= whole ? count : ahead);
  const from = (step: number) => order[(((at + step * to) % count) + count) % count]!;
  const steps = (many: number, way: number) => Array.from({ length: many }, (_, i) => from((i + 1) * way));
  const all = [...steps(ahead, 1), ...steps(behind, -1), ...(count <= whole ? steps(count, 1) : [])];
  return [...new Set(all)].filter((symbol) => symbol !== open);
}

/** How far to look ahead online, where each stock counts for the person. While `enough` of the likeliest are asked for, nothing is: else each step would be a request for one more. */
const CALM = { ahead: 20, enough: 10 };
/** For someone who goes through a table fast: a request may take as long as thirty steps. */
const FAST = { ahead: 50, enough: 30 };
/** Steps that follow each other within so many ms, and so many of them in a row, are fast. */
const QUICK = 400, IN_A_ROW = 2;

/** Says how far to look from the stock that's open now. */
export function makePace(now = () => performance.now()) {
  let before = "", at = -Infinity, quick = 0;
  return (open: string) => {
    if (open !== before) {
      quick = now() - at < QUICK ? quick + 1 : 0;
      before = open;
      at = now();
    }
    return quick >= IN_A_ROW ? FAST : CALM;
  };
}

/** `load` fetches some stocks at once, no more than `MOST_AT_ONCE`. */
export function makeAhead(load: (symbols: readonly string[]) => Promise<unknown>, atOnce = 2) {
  const asked = new Set<string>();
  let waiting: string[] = [], running = 0;

  function fetchThese(symbols: readonly string[]) {
    for (const symbol of symbols) asked.add(symbol);
    running++;
    void load(symbols).catch(() => {
      // Out of reach, or enough for today: the others would fail too. What is wanted next tries again.
      for (const symbol of symbols) asked.delete(symbol);
      waiting = [];
    }).finally(() => {
      running--;
      next();
    });
  }
  function next() {
    while (running < atOnce && waiting.length) fetchThese(waiting.splice(0, MOST_AT_ONCE));
  }

  return {
    /** These from now on, the likeliest first: what still waited from before is dropped. */
    want(symbols: readonly string[], enough = CALM.enough) {
      waiting = symbols.slice(0, enough).every((symbol) => asked.has(symbol)) && !waiting.length ? [] : symbols.filter((symbol) => !asked.has(symbol));
      next();
    },
    /** These now, whatever else is on its way. */
    now(symbols: readonly string[]) {
      const missing = symbols.filter((symbol) => !asked.has(symbol)).slice(0, MOST_AT_ONCE);
      waiting = waiting.filter((other) => !missing.includes(other));
      if (missing.length) fetchThese(missing);
    },
    /** The day's data is another. */
    forget() {
      asked.clear();
      waiting = [];
    },
  };
}

/** So long the pointer stays on something it's meant for, in ms. */
const REST = 80;

/** Calls `act` with what `of` says of the place where the pointer comes to rest within `box`. */
export function onRest<T>(box: HTMLElement, of: (on: Element) => T | null | undefined, act: (found: T) => void) {
  let timer: number | undefined;
  box.addEventListener("pointerover", ({ target, pointerType }) => {
    clearTimeout(timer);
    // A finger opens what it touches.
    const found = pointerType !== "touch" && target instanceof Element ? of(target) : null;
    if (found != null) timer = window.setTimeout(act, REST, found);
  });
  box.addEventListener("pointerleave", () => clearTimeout(timer));
}
