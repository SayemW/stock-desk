import { USER_AGENT } from "./config.ts";
import { outgoing } from "./limits.ts";
import { HttpError, Limited, retryAfter } from "../shared/http-error.ts";

export { HttpError, Limited };

/** For catching an error inside `cached`: does without, but never keeps for everybody what one visitor's limit left out. */
export const unlessLimited = <T>(without: () => T) => (error: unknown): T => {
  if (error instanceof Limited) throw error;
  return without();
};

const refusal = outgoing();

/** Requests to one host, spaced at least `gap` ms apart. */
export function politeClient(gap: number, userAgent = USER_AGENT) {
  let next = 0;
  return async function get(url: string, timeout = 30_000): Promise<Response> {
    const at = Math.max(Date.now(), next), refused = refusal(new URL(url).host, at - Date.now());
    if (refused) throw new Limited(refused.status, refused.seconds);
    next = at + gap;
    await new Promise((r) => setTimeout(r, Math.max(0, at - Date.now())));
    const res = await fetch(url, { headers: { "user-agent": userAgent }, signal: AbortSignal.timeout(timeout) });
    if (!res.ok) throw new HttpError(res.status, `${new URL(url).host} answered ${res.status}`, retryAfter(res.headers));
    return res;
  };
}

/** Lets every worker hold off together after one is told to slow down. */
export function holdOff() {
  let until = 0;
  return {
    // Another worker may lengthen the wait while this one sleeps.
    async wait() {
      while (Date.now() < until) await new Promise((r) => setTimeout(r, Math.max(0, until - Date.now())));
    },
    hold(ms: number) {
      until = Math.max(until, Date.now() + ms);
    },
  };
}
