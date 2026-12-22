// The ready-made files at our address (docs/ready-made.md), and the page's answers from them. Where the
// server gives out none, every question goes to the server itself.
import { HOME } from "../shared/ready.ts";
import { answered } from "./answer.ts";
import { makeDesk } from "./desk.ts";
import { NotInFiles, type GetFile } from "./night.ts";
import { Refused } from "./own.ts";

/** A new night comes once a day, and each look is one of the calls that a day has for everybody. */
const LOOK = 30 * 60_000;
/** On one's own computer a look costs nothing, and the server there says how far the data is. */
const atHome = (night: string | null) => night === null || night.startsWith(HOME);

export type Read = <T>(address: string, as: "text" | "json") => Promise<T>;

export function makeFiles(read: Read, now = Date.now) {
  /** The night's name; null where there are no files at all. */
  let night: Promise<string | null> | null = null;
  let looked = 0, begun = false;

  function look(): Promise<string | null> {
    looked = now();
    const asked = read<string>("/n/current", "text").then((name) => name.trim(), (error: unknown) => {
      if (error instanceof Refused && error.status === 404) return null;
      throw error;
    });
    // Without an answer, the next question asks again.
    asked.catch(() => { if (night === asked) night = null; });
    return asked;
  }

  const get: GetFile = async (name) => {
    // Asked for a second time, the first part of this night has turned out to be over.
    if (name === "first" && begun) night = look();
    if (name === "first") begun = true;
    const tonight = await (night ??= look());
    if (tonight === null) throw new Refused(404, "The figures are just being replaced. Please try again in a moment.");
    return read(`/n/${tonight}/${name.split("/").map(encodeURIComponent).join("/")}`, "json");
  };
  let answer = makeDesk(get);

  /** Begins anew where a new night is there. */
  async function renew() {
    const before = await night, asked = look(), found = await asked;
    if (found === before) return;
    night = asked;
    begun = false;
    answer = makeDesk(get);
  }

  /** The answer, or null where the server is to be asked. `seen` says whether someone is looking at the page. */
  return async function fromFiles<T>(path: string, payload?: unknown, seen = true): Promise<{ answer: T } | null> {
    const known = night !== null;
    let tonight = await (night ??= look());
    // How far everything is, the page asks every few minutes. What it has stays good if this fails.
    if (path === "status" && seen && known && (atHome(tonight) || now() - looked >= LOOK)) {
      await renew().catch(() => {});
      tonight = await night;
    }
    if (tonight === null || (path === "status" && atHome(tonight))) return null;
    try {
      const found = answer(path, payload);
      return found && { answer: await (found as Promise<T>) };
    } catch (error) {
      // Meanwhile the server may have stopped giving out files.
      if (error instanceof NotInFiles || (await night) === null) return null;
      throw error;
    }
  };
}

const files = makeFiles(async <T>(address: string, as: "text" | "json") => {
  // The browser may hold each file for good, as a night's address is never used again.
  const response = await fetch(address);
  return as === "text" && response.ok ? await response.text() as T : answered<T>(response);
});
export const fromFiles = <T>(path: string, payload?: unknown) => files<T>(path, payload, path !== "status" || !document.hidden);
