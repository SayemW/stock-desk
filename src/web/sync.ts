// Keeps this browser's copy and the server in step while someone is signed in.
import type { ItemId } from "./own-items.ts";
import { refusal, Refused, UsedUp, type Answer, type Own, type Server } from "./own.ts";

/** After the last change, so that dragging or typing isn't a request for every step. */
const QUIET = 1000;
/** The browser lets a request outlive the page only up to 64 KB for all of them. */
const OUTLIVES = 30_000;

async function call<T>(person: string, method: string, path: string, body?: unknown): Promise<T> {
  const text = body === undefined ? undefined : JSON.stringify(body);
  const response = await fetch(`/api/own${path}`, {
    method, body: text, keepalive: method !== "GET" && (text?.length ?? 0) < OUTLIVES,
    // Another tab may have signed in as someone else since: the server compares.
    headers: { "X-Person": person, ...(text !== undefined && { "Content-Type": "application/json" }) },
  });
  const answer = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw refusal(response, answer.error);
  return answer;
}

const pathOf = (id: ItemId) => `/${id.slice(0, id.indexOf("/"))}/${encodeURIComponent(id.slice(id.indexOf("/") + 1))}`;

export const serverFor = (person: string): Server => ({
  since: (time) => call<Answer>(person, "GET", time === null ? "" : `?since=${time}`),
  put: (id, value) => call(person, "PUT", pathOf(id), value),
  remove: (id) => call(person, "DELETE", pathOf(id)),
  many: (items) => call(person, "PUT", "", { items }),
  along: (items) => call(person, "POST", "", { items }),
});

/** Signs out or deletes the account. Without a session there's nothing left to end. */
export async function endSession(path: string, person: string): Promise<"done" | "someone else" | "no answer"> {
  const response = await fetch(path, { method: "POST", headers: { "X-Person": person } }).catch(() => null);
  if (response?.status === 412) return "someone else";
  return response && (response.ok || response.status === 401) ? "done" : "no answer";
}

interface Says {
  /** The session has ended, or is someone else's now; what isn't sent waits. */
  ended(): void;
  /** Something can't be kept on the server, and why. */
  problem(why: string): void;
  /** The host answers nobody until midnight UTC; what isn't sent waits. */
  usedUp(why: string): void;
}

export function makeSync(own: Pick<Own, "send" | "fetch">, to: () => Server, says: Says) {
  let running: Promise<void> | null = null, again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function round() {
    const server = to();
    try {
      const problem = await own.send(server);
      if (problem) says.problem(problem);
      await own.fetch(server);
    } catch (error) {
      // Anything else may pass: what isn't sent goes with the next round.
      if (error instanceof Refused && [401, 412].includes(error.status)) says.ended();
      if (error instanceof UsedUp) says.usedUp(error.message);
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
