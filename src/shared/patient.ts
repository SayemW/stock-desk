// Asking Yahoo for prices of right now: one pace and one pause for all that does.
import { HttpError, Limited } from "./http-error.ts";
import { phaseAt, settledAt } from "./live.ts";

export const HOST = "https://query1.finance.yahoo.com/v8/finance";
/** Just under a minute, so that a page that asks every minute gets new prices. */
const FRESH = 55_000;
/**
 * After a refusal or no answer nothing is asked for so long, twice as long after each more in a row, up to the most: "truncated
 * exponential backoff", as in Google's clients, whose most is about a minute too. Where the other server says how long, that counts.
 */
const REST = { first: 5000, most: 60_000, asked: 60 * 60_000 };

/** Whether something kept has to be asked for again: during trading, once it's as old as `fresh`, in ms. */
export function stale(kept: { fetched: number } | undefined, now: number, fresh = FRESH): boolean {
  if (!kept) return true;
  // Once closing prices are final, one more look at each stock is enough.
  return phaseAt(now) === "after" ? kept.fetched < settledAt(now) : now - kept.fetched >= fresh;
}

const unknown = (error: Error) => error instanceof HttpError && [400, 404, 422].includes(error.status);

type Get = (url: string) => Promise<Response>;

/** Until when nothing is asked, how long that is after the next failure, and what the last one was; "" once there was an answer. */
export interface Rest { resume: number; next: number; why: string }
export const rested = (): Rest => ({ resume: 0, next: REST.first, why: "" });

/**
 * Shares a request already on its way, and stops asking for a while when one is refused or fails. After that one alone
 * tries, and the others wait for what comes of it. `rest` can outlive this, and be shared.
 */
export function patient(get: Get, clock: () => number, rest = rested()) {
  const asked = new Map<string, Promise<void>>();

  function failed(error: Error, isTrial: boolean) {
    // Not Yahoo's answer: the other visitors' requests go on.
    if (error instanceof Limited) return;
    console.error("Live prices:", error instanceof HttpError ? error.message : error.name);
    // A stock Yahoo doesn't know, or has no such days of, says nothing about the others, but it is an answer.
    if (unknown(error)) return isTrial ? answered(isTrial) : undefined;
    const now = clock(), wait = error instanceof HttpError ? Math.min(error.wait, REST.asked) : 0;
    rest.why = error instanceof HttpError ? String(error.status) : "no answer";
    // Requests that fail together count as one failure.
    if (isTrial || now >= rest.resume) {
      rest.resume = now + rest.next;
      rest.next = Math.min(rest.next * 2, REST.most);
    }
    rest.resume = Math.max(rest.resume, now + wait);
  }

  function answered(isTrial: boolean) {
    rest.next = REST.first;
    if (!isTrial) return;
    rest.resume = 0;
    rest.why = "";
  }

  return {
    ready: () => clock() >= rest.resume,
    /** Why nothing is asked just now; "" where that isn't so. */
    why: () => rest.why,
    /** `none` is told where there is nothing to be had, as of a stock Yahoo doesn't know. */
    ask(url: string, take: (answer: unknown) => void, none = () => {}): Promise<void> {
      let job = asked.get(url);
      if (!job) {
        const isTrial = !!rest.why;
        // Not until it's answered: at the host the call that asks can end before that.
        if (isTrial) rest.resume = Math.max(rest.resume, clock() + rest.next);
        job = get(url)
          .then(async (response) => {
            take(await response.json());
            answered(isTrial);
          })
          .catch((error: Error) => { if (unknown(error)) none(); failed(error, isTrial); })
          .finally(() => asked.delete(url));
        asked.set(url, job);
      }
      return job;
    },
  };
}

export type Patient = ReturnType<typeof patient>;
