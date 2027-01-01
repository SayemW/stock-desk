// Long work done in turns, so that requests are answered in between.
import { setImmediate as breathe, setTimeout as sleep } from "node:timers/promises";

/** How long to work before letting waiting requests through, in ms. */
const TURN = 20;
/** So long at most does the work stand still for one answer, in ms: Yahoo may take its time. */
const HOLD = 3000;
/** And so long does it go on after that, in turns, before it stands still again, in ms. */
const FREE = 1000;

const asked = new Set<Promise<unknown>>();
/** Until then the work doesn't stand still again. */
let free = 0;

/**
 * Makes an answer that somebody is looking at the page for, while long work stands still. Between turns alone it would take
 * seconds: what comes from Yahoo comes in hundreds of pieces, and each would wait for a turn of its own. The answer must not
 * be waiting for such work itself.
 */
export function first<T>(answer: () => Promise<T>): Promise<T> {
  const made = answer(), done = Promise.race([made.catch(() => {}), sleep(HOLD, undefined, { ref: false })]);
  asked.add(done);
  void done.then(() => asked.delete(done));
  return made;
}

/** Lets requests through, and those of `first` to their end, but no longer than for one: whoever steps through many stocks doesn't stop the work for good. */
export async function letThrough(): Promise<void> {
  await breathe();
  const since = performance.now();
  while (asked.size && performance.now() >= free) {
    await Promise.all(asked);
    // What comes next on the page is asked for once this is there.
    await breathe();
    if (performance.now() - since >= HOLD) free = performance.now() + FREE;
  }
}

/** Call and await between small pieces of long work: lets requests through when it's time. */
export function giveWay() {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < TURN) return;
    await letThrough();
    since = performance.now();
  };
}
