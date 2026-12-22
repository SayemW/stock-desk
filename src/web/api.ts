import { dated, isDated, pastDay } from "./past.ts";

async function ask<T>(path: string, init: RequestInit): Promise<T> {
  const day = pastDay();
  const response = await fetch(`/api/${dated(path, day)}`, init);
  const body = await response.json();
  // The page has moved to another day meanwhile and asked again. This answer must reach nobody.
  if (isDated(path) && day !== pastDay()) return new Promise(() => {});
  if (!response.ok) throw new Error(body.error ?? `The server answered ${response.status}`);
  return body as T;
}

/** Asks about the day the page shows. */
export const api = <T>(path: string, method = "GET") => ask<T>(path, { method });

export const post = <T>(path: string, payload: unknown) =>
  ask<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });

/** All of a stock's prices whatever day the page shows, for whoever cuts them itself. */
export async function wholeHistory<T>(symbol: string): Promise<T> {
  const response = await fetch(`/api/history/${encodeURIComponent(symbol)}`);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? `The server answered ${response.status}`);
  return body as T;
}
