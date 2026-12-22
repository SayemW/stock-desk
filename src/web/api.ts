import { own } from "./keep.ts";
import { refusal, UsedUp } from "./own.ts";
import { dated, isDated, pastDay, untilMoved } from "./past.ts";

/** Pauses in ms before a past day is asked for again. They grow, so that two windows on different days let each other finish. */
const PAUSES = [500, 1000, 2000, 4000, 8000];
/** For an answer that must reach nobody: the page has moved to another day meanwhile and asked again. */
const nobody = () => new Promise<never>(() => {});

async function ask<T>(path: string, init: RequestInit): Promise<T> {
  if (!isDated(path)) return answered<T>(await fetch(`/api/${path}`, init));
  const day = pastDay(), signal = untilMoved(), address = `/api/${dated(path, day)}`;
  try {
    let response = await fetch(address, { ...init, signal });
    for (const pause of day ? PAUSES : []) {
      // The server works out one past day at a time, and was asked for another.
      if (response.status !== 409) break;
      await new Promise((done) => setTimeout(done, pause));
      response = await fetch(address, { ...init, signal });
    }
    const answer = await answered<T>(response);
    return signal.aborted ? await nobody() : answer;
  } catch (error) {
    if (signal.aborted) return nobody();
    throw error;
  }
}

async function answered<T>(response: Response): Promise<T> {
  // Turned away before the API answers, it isn't JSON.
  const body = await (response.ok ? response.json() : response.json().catch(() => ({})));
  // 412: the session is someone else's by now.
  if (response.status === 401 || response.status === 412) document.dispatchEvent(new Event("sign-in-needed"));
  if (!response.ok) {
    const why = refusal(response, body.error);
    if (why instanceof UsedUp) document.dispatchEvent(new CustomEvent("used-up", { detail: why.message }));
    throw why;
  }
  return body as T;
}

/** Asks about the day the page shows. */
export const api = <T>(path: string, method = "GET") =>
  // Lists are those of the person on this page: the server compares, as another tab may have signed in as someone else.
  ask<T>(path, { method, keepalive: method === "DELETE", ...(own.person !== null && { headers: { "X-Person": own.person } }) });

export const post = <T>(path: string, payload: unknown) =>
  ask<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });

/** All of a stock's prices whatever day the page shows, for whoever cuts them itself. */
export async function wholeHistory<T>(symbol: string): Promise<T> {
  return answered<T>(await fetch(`/api/history/${encodeURIComponent(symbol)}`));
}
