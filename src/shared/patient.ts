// Asking Yahoo for prices of right now: one pace and one pause for all that does.
import { HttpError, Limited } from "./http-error.ts";
import { phaseAt, settledAt } from "./live.ts";

export const HOST = "https://query1.finance.yahoo.com/v8/finance";
/** Just under a minute, so that a page that asks every minute gets new prices. */
const FRESH = 55_000;
const PAUSE = 5 * 60_000;
const LONGEST_PAUSE = 60 * 60_000;

/** Whether something kept has to be asked for again: during trading, once it's as old as `fresh`, in ms. */
export function stale(kept: { fetched: number } | undefined, now: number, fresh = FRESH): boolean {
  if (!kept) return true;
  // Once closing prices are final, one more look at each stock is enough.
  return phaseAt(now) === "after" ? kept.fetched < settledAt(now) : now - kept.fetched >= fresh;
}

const unknown = (error: Error) => error instanceof HttpError && [400, 404, 422].includes(error.status);

type Get = (url: string) => Promise<Response>;

/** Until when nothing is asked after a refusal, and how long the next pause would be. */
export interface Rest { resume: number; pause: number }
export const rested = (): Rest => ({ resume: 0, pause: PAUSE });

/** Shares a request already on its way, and stops asking for a while when one is refused. `rest` can outlive it, and be shared. */
export function patient(get: Get, clock: () => number, rest = rested()) {
  const asked = new Map<string, Promise<void>>();

  function failed(error: Error) {
    // Not Yahoo's answer: the other visitors' requests go on.
    if (error instanceof Limited) return;
    console.error("Live prices:", error instanceof HttpError ? error.message : error.name);
    // A stock Yahoo doesn't know, or has no such days of, says nothing about the others.
    if (unknown(error)) return;
    // Requests refused together count as one refusal.
    if (clock() < rest.resume) return;
    rest.resume = clock() + rest.pause;
    rest.pause = Math.min(rest.pause * 2, LONGEST_PAUSE);
  }

  return {
    ready: () => clock() >= rest.resume,
    /** `none` is told where there is nothing to be had, as of a stock Yahoo doesn't know. */
    ask(url: string, take: (answer: unknown) => void, none = () => {}): Promise<void> {
      let job = asked.get(url);
      if (!job) {
        job = get(url)
          .then(async (response) => {
            take(await response.json());
            rest.pause = PAUSE;
          })
          .catch((error: Error) => { if (unknown(error)) none(); failed(error); })
          .finally(() => asked.delete(url));
        asked.set(url, job);
      }
      return job;
    },
  };
}

export type Patient = ReturnType<typeof patient>;
