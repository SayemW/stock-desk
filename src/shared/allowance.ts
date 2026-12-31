// So many at once, and then so many a second.

interface Rate {
  /** How many at once, after a rest. */
  burst: number;
  perSecond: number;
}

/** More names than this aren't remembered, so that many addresses can't fill the memory. */
const MOST = 10_000;

/** Counts by name. Gives 0 and takes one if there is one left, `spared` of them for others, else the seconds until there is. */
export function allowance({ burst, perSecond }: Rate, clock = () => Date.now(), most = MOST) {
  const kept = new Map<string, { left: number; at: number }>();
  return (name: string, spared = 0): number => {
    const now = clock(), before = kept.get(name);
    const left = before ? Math.min(burst, before.left + ((now - before.at) / 1000) * perSecond) : burst;
    const short = 1 + spared - left;
    // Put in again at the end, so that the first is the one not seen for the longest time.
    kept.delete(name);
    kept.set(name, { left: short > 0 ? left : left - 1, at: now });
    if (kept.size > most) kept.delete(kept.keys().next().value!);
    return short > 0 ? Math.ceil(short / perSecond) : 0;
  };
}
