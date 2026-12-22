// Fetching stocks before they're opened: those next to the open one, and what the pointer rests on.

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

/** `load` fetches one stock. Few at a time, so that what is opened meanwhile doesn't wait. */
export function makeAhead(load: (symbol: string) => Promise<unknown>, atOnce = 3) {
  const asked = new Set<string>();
  let waiting: string[] = [], running = 0;

  function next() {
    while (running < atOnce && waiting.length) {
      const symbol = waiting.shift()!;
      if (asked.has(symbol)) continue;
      asked.add(symbol);
      running++;
      void load(symbol).catch(() => {
        // Out of reach, or enough for today: the others would fail too. What comes next tries again.
        asked.delete(symbol);
        waiting = [];
      }).finally(() => {
        running--;
        next();
      });
    }
  }

  return {
    /** These from now on: what still waited from before is dropped. */
    want(symbols: readonly string[]) {
      waiting = [...symbols];
      next();
    },
    /** This one before all others. */
    first(symbol: string) {
      waiting.unshift(symbol);
      next();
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
