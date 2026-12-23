// Asking Yahoo for prices of right now: one pace and one pause for all that does.
import { HttpError, Limited } from "./http-error.ts";
import { phaseAt, settledAt } from "./live.ts";

export const HOST = "https://query1.finance.yahoo.com/v8/finance";
/** Just under a minute, so that a page that asks every minute gets new prices. */
const FRESH = 55_000;
const PAUSE = 5 * 60_000;
const LONGEST_PAUSE = 60 * 60_000;
/** After an answer that failed on the way, and so says nothing about asking too much: twice as long each time, up to `PAUSE`. */
const MOMENT = 5000;

/** Whether something kept has to be asked for again: during trading, once it's as old as `fresh`, in ms. */
export function stale(kept: { fetched: number } | undefined, now: number, fresh = FRESH): boolean {
  if (!kept) return true;
  // Once closing prices are final, one more look at each stock is enough.
  return phaseAt(now) === "after" ? kept.fetched < settledAt(now) : now - kept.fetched >= fresh;
}

const isRefusal = (error: Error) => error instanceof HttpError && error.status < 500;
const unknown = (error: Error) => error instanceof HttpError && [400, 404, 422].includes(error.status);

type Get = (url: string) => Promise<Response>;

/** Until when nothing is asked, and until when for a refusal; how long that would be after the next refusal, and after the next failure on the way. */
export interface Rest { resume: number; refused: number; pause: number; moment: number }
export const rested = (): Rest => ({ resume: 0, refused: 0, pause: PAUSE, moment: MOMENT });

/** Shares a request already on its way, and stops asking for a while when one is refused, and for a moment when one fails. `rest` can outlive it, and be shared. */
export function patient(get: Get, clock: () => number, rest = rested()) {
  const asked = new Map<string, Promise<void>>();

  function failed(error: Error) {
    // Not Yahoo's answer: the other visitors' requests go on.
    if (error instanceof Limited) return;
    console.error("Live prices:", error instanceof HttpError ? error.message : error.name);
    // A stock Yahoo doesn't know, or has no such days of, says nothing about the others.
    if (unknown(error)) return;
    // Requests that fail together count as one failure, but a refusal among them counts as such.
    if (!isRefusal(error)) {
      if (clock() < rest.resume) return;
      rest.resume = clock() + rest.moment;
      rest.moment = Math.min(rest.moment * 2, PAUSE);
      return;
    }
    if (clock() < rest.refused) return;
    rest.resume = rest.refused = clock() + rest.pause;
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
            rest.moment = MOMENT;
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
