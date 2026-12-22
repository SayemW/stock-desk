// Asking Yahoo for prices of right now: one pace and one pause for all that does.
import { phaseAt, settledAt } from "../shared/live.ts";
import { HttpError, Limited, politeClient } from "./fetch.ts";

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

/** Shares a request already on its way, and stops asking for a while when one is refused. */
export function patient(get: Get, clock: () => number) {
  const asked = new Map<string, Promise<void>>();
  let resume = 0;
  let pause = PAUSE;

  function failed(error: Error) {
    // Not Yahoo's answer: the other visitors' requests go on.
    if (error instanceof Limited) return;
    console.error("Live prices:", error.message);
    // A stock Yahoo doesn't know, or has no such days of, says nothing about the others.
    if (unknown(error)) return;
    // Requests refused together count as one refusal.
    if (clock() < resume) return;
    resume = clock() + pause;
    pause = Math.min(pause * 2, LONGEST_PAUSE);
  }

  return {
    ready: () => clock() >= resume,
    /** `none` is told where there is nothing to be had, as of a stock Yahoo doesn't know. */
    ask(url: string, take: (answer: unknown) => void, none = () => {}): Promise<void> {
      let job = asked.get(url);
      if (!job) {
        job = get(url)
          .then(async (response) => {
            take(await response.json());
            pause = PAUSE;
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

// Its own pace, so that it never waits behind a bulk download.
export const yahooNow = patient(politeClient(200), Date.now);
