import { patiently } from "./patience.ts";
import { dated, isDated, pastDay, untilMoved } from "./past.ts";

/** Pauses in ms before a past day is asked for again. They grow, so that two windows on different days let each other finish. */
const PAUSES = [500, 1000, 2000, 4000, 8000];
/** For an answer that must reach nobody: the page has moved to another day meanwhile and asked again. */
const nobody = () => new Promise<never>(() => {});

async function ask<T>(path: string, init: RequestInit): Promise<T> {
  if (!isDated(path)) return answered<T>(await patiently(() => fetch(`/api/${path}`, init)));
  const day = pastDay(), signal = untilMoved(), address = `/api/${dated(path, day)}`;
  const send = () => patiently(() => fetch(address, { ...init, signal }));
  try {
    let response = await send();
    for (const pause of day ? PAUSES : []) {
      // The server works out one past day at a time, and was asked for another.
      if (response.status !== 409) break;
      await new Promise((done) => setTimeout(done, pause));
      response = await send();
    }
    const answer = await answered<T>(response);
    return signal.aborted ? await nobody() : answer;
  } catch (error) {
    if (signal.aborted) return nobody();
    throw error;
  }
}

async function answered<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? `The server answered ${response.status}`);
  return body as T;
}

/** Asks about the day the page shows. */
export const api = <T>(path: string, method = "GET") => ask<T>(path, { method });

export const post = <T>(path: string, payload: unknown) =>
  ask<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });

/** All of a stock's prices whatever day the page shows, for whoever cuts them itself. */
export async function wholeHistory<T>(symbol: string): Promise<T> {
  return answered<T>(await patiently(() => fetch(`/api/history/${encodeURIComponent(symbol)}`)));
}
