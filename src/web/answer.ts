// What every answer from our address goes through, whether it is worked out for the question or a file.
import { refusal, UsedUp } from "./own.ts";
import { loadLater } from "./build.ts";

/** `fetch`, which says in every browser's own words that there was no answer, in ours. */
export const reach = (address: string, init?: RequestInit) => fetch(address, init).catch((error: unknown) => {
  throw error instanceof TypeError ? new Error("There's no connection to Stock Desk right now.", { cause: error }) : error;
});

/** Pauses in ms before a past day is asked for again. They grow, so that two windows on different days let each other finish. */
const PAUSES = [500, 1000, 2000, 4000, 8000];

/** One's own computer works out one past day at a time, and answers 409 where it was asked for another meanwhile. */
export async function patiently(ask: () => Promise<Response>): Promise<Response> {
  let response = await ask();
  for (const pause of PAUSES) {
    if (response.status !== 409) break;
    await new Promise((done) => setTimeout(done, pause));
    response = await ask();
  }
  return response;
}

export async function answered<T>(response: Response): Promise<T> {
  // Turned away before the API answers, it isn't JSON.
  const body = await (response.ok ? response.json() : response.json().catch(() => ({})));
  // 412: the session is someone else's by now.
  if (response.status === 401 || response.status === 412) document.dispatchEvent(new Event("sign-in-needed"));
  // The page reads what a function only hands on, as that would take it too long.
  if (response.ok && response.headers.get("x-form") === "yahoo") return await (await loadLater()).readYahoo(new URL(response.url), body) as T;
  if (!response.ok) {
    const why = refusal(response, body.error);
    if (why instanceof UsedUp) document.dispatchEvent(new CustomEvent("used-up", { detail: why.message }));
    throw why;
  }
  return body as T;
}
