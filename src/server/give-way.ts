// Long work done in turns, so that requests are answered in between.

/** How long to work before letting waiting requests through, in ms. */
const TURN = 20;

/** Call and await between small pieces of long work: lets requests through when it's time. */
export function giveWay() {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < TURN) return;
    await new Promise((resolve) => setImmediate(resolve));
    since = performance.now();
  };
}
