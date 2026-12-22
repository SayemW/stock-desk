// Keeps this browser's copy and the server in step while someone is signed in.
import type { ItemId } from "./own-items.ts";
import { Refused, type Answer, type Own, type Server } from "./own.ts";

/** After the last change, so that dragging or typing isn't a request for every step. */
const QUIET = 1000;
/** The browser lets a request outlive the page only up to 64 KB for all of them. */
const OUTLIVES = 30_000;

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const text = body === undefined ? undefined : JSON.stringify(body);
  const response = await fetch(`/api/own${path}`, {
    method, body: text, keepalive: method !== "GET" && (text?.length ?? 0) < OUTLIVES,
    ...(text !== undefined && { headers: { "Content-Type": "application/json" } }),
  });
  const answer = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Refused(response.status, answer.error ?? `The server answered ${response.status}`);
  return answer;
}

const pathOf = (id: ItemId) => `/${id.slice(0, id.indexOf("/"))}/${encodeURIComponent(id.slice(id.indexOf("/") + 1))}`;

export const server: Server = {
  since: (time) => call<Answer>("GET", time === null ? "" : `?since=${time}`),
  put: (id, value) => call("PUT", pathOf(id), value),
  remove: (id) => call("DELETE", pathOf(id)),
  along: (items) => call("POST", "", { items }),
};

interface Says {
  /** The session has ended; what isn't sent waits. */
  ended(): void;
  /** Something can't be kept on the server, and why. */
  problem(why: string): void;
}

export function makeSync(own: Pick<Own, "send" | "fetch">, to: Server, says: Says) {
  let running: Promise<void> | null = null, again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function round() {
    try {
      const problem = await own.send(to);
      if (problem) says.problem(problem);
      await own.fetch(to);
    } catch (error) {
      // Anything else may pass: what isn't sent goes with the next round.
      if (error instanceof Refused && error.status === 401) says.ended();
    }
  }

  /** One round at a time; asked for during one, another follows. */
  function now(): Promise<void> {
    clearTimeout(timer);
    if (running) {
      again = true;
      return running;
    }
    running = round().then(() => {
      running = null;
      if (!again) return undefined;
      again = false;
      return now();
    });
    return running;
  }

  return {
    now,
    soon() {
      clearTimeout(timer);
      timer = setTimeout(() => void now(), QUIET);
    },
  };
}
