import { answered } from "./answer.ts";
import { fromFiles } from "./files.ts";
import { own } from "./keep.ts";
import { dated, isDated, pastDay, untilMoved } from "./past.ts";

/** Pauses in ms before a past day is asked for again. They grow, so that two windows on different days let each other finish. */
const PAUSES = [500, 1000, 2000, 4000, 8000];
/** For an answer that must reach nobody: the page has moved to another day meanwhile and asked again. */
const nobody = () => new Promise<never>(() => {});

/** `fetch`, which says in every browser's own words that there was no answer, in ours. */
const reach = (address: string, init?: RequestInit) => fetch(address, init).catch((error: unknown) => {
  throw error instanceof TypeError ? new Error("There's no connection to Stock Desk right now.", { cause: error }) : error;
});

async function ask<T>(path: string, init: RequestInit, payload?: unknown): Promise<T> {
  if (!isDated(path)) return (await fromFiles<T>(path, payload))?.answer ?? answered<T>(await reach(`/api/${path}`, init));
  const day = pastDay(), signal = untilMoved(), address = `/api/${dated(path, day)}`;
  try {
    const made = day ? null : await fromFiles<T>(path, payload);
    if (signal.aborted) return await nobody();
    if (made) return made.answer;
    let response = await reach(address, { ...init, signal });
    for (const pause of day ? PAUSES : []) {
      // The server works out one past day at a time, and was asked for another.
      if (response.status !== 409) break;
      await new Promise((done) => setTimeout(done, pause));
      response = await reach(address, { ...init, signal });
    }
    const answer = await answered<T>(response);
    return signal.aborted ? await nobody() : answer;
  } catch (error) {
    if (signal.aborted) return nobody();
    throw error;
  }
}

/** Asks about the day the page shows. */
export const api = <T>(path: string, method = "GET") =>
  // Lists are those of the person on this page: the server compares, as another tab may have signed in as someone else.
  ask<T>(path, { method, ...(own.person !== null && { headers: { "X-Person": own.person } }) });

export const post = <T>(path: string, payload: unknown) =>
  ask<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }, payload);

/** All of a stock's prices whatever day the page shows, for whoever cuts them itself. */
export async function wholeHistory<T>(symbol: string): Promise<T> {
  const made = await fromFiles<T>(`whole/${encodeURIComponent(symbol)}`);
  return made ? made.answer : answered<T>(await reach(`/api/history/${encodeURIComponent(symbol)}`));
}
