// How much one visitor may ask of this server, and all of them together of Yahoo and SEC.
// The daily download has no visitor and keeps its own pace.
import { AsyncLocalStorage } from "node:async_hooks";

interface Rate {
  /** How many at once, after a rest. */
  burst: number;
  perSecond: number;
}

/** More names than this aren't remembered, so that many addresses can't fill the memory. */
const MOST = 10_000;

/** Counts by name. Gives 0 and takes one if there is one left, else the seconds until there is. */
export function allowance({ burst, perSecond }: Rate, clock = () => Date.now(), most = MOST) {
  const kept = new Map<string, { left: number; at: number }>();
  return (name: string): number => {
    const now = clock(), before = kept.get(name);
    const left = before ? Math.min(burst, before.left + ((now - before.at) / 1000) * perSecond) : burst;
    // Put in again at the end, so that the first is the one not seen for the longest time.
    kept.delete(name);
    kept.set(name, { left: left < 1 ? left : left - 1, at: now });
    if (kept.size > most) kept.delete(kept.keys().next().value!);
    return left < 1 ? Math.ceil((1 - left) / perSecond) : 0;
  };
}

/** The longest any of the names has to wait; 0 if all may go on. */
export const longest = (take: (name: string) => number, names: readonly string[]) => Math.max(0, ...names.map(take));

/** New requests to Yahoo and SEC that one visitor leads to. Opening a stock nobody has looked at today takes about five. */
const ONE = { burst: 240, perSecond: 1 };
/** The same for all visitors, to each of the two: Yahoo refused everything for a while after about 2,000 at eight a second. */
const ALL = { burst: 400, perSecond: 2 };
/** Nobody waits longer than this for a turn. */
const QUEUE = 10_000;

const visiting = new AsyncLocalStorage<readonly string[]>();

/** Runs `job` for a visitor: whatever it asks of other servers counts for all of the names. */
export const asVisitor = <T>(names: readonly string[], job: () => T): T => visiting.run(names, job);

/** Who is behind the request being answered: the person if there is one, else the address. At home everybody is the same. */
export const visitor = (): string => visiting.getStore()?.at(-1) ?? "";

export interface Refusal { status: 429 | 503; seconds: number }

export function outgoing(clock = () => Date.now()) {
  const one = allowance(ONE, clock), all = allowance(ALL, clock);
  /** Whether a request to `host`, whose turn is in `wait` ms, may not be sent. */
  return (host: string, wait: number): Refusal | null => {
    const names = visiting.getStore();
    if (!names) return null;
    if (wait > QUEUE) return { status: 503, seconds: Math.ceil(wait / 1000) };
    const mine = longest(one, names);
    if (mine) return { status: 429, seconds: mine };
    // query1 and query2 are both Yahoo.
    const seconds = all(host.split(".").slice(-2).join("."));
    return seconds ? { status: 503, seconds } : null;
  };
}
