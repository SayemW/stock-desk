// Putting many stocks into a list, or taking them off it, in one request, and what takes that back.
import type { Watchlist } from "../shared/types.ts";
import { enc } from "./kept.ts";

/** What was done to many stocks at once. */
export interface Change {
  /** How many of them it changed. */
  count: number;
  undo(): Promise<boolean>;
}

interface Lists {
  all(): readonly Watchlist[];
  /** Asks the server and then shows the answer. Whether it worked. */
  change(path: string | null, method: "PUT" | "DELETE", then: () => void): Promise<boolean>;
  /** What makes a new list, once its name is typed in; null if it wasn't. */
  create(): string | null;
  /** Shows the open list anew. */
  redraw(): void;
  now(): number;
}

export function listChanges({ all, change, create, redraw, now }: Lists) {
  /** Null where it didn't work. */
  async function put(id: number, symbols: readonly string[], included: boolean): Promise<Change | null> {
    const before = all().find((l) => l.id === id)?.symbols ?? [];
    const meant = symbols.filter((s) => before.includes(s) !== included), path = (some: readonly string[]) => `watch/${id}?symbol=${enc(some.join(","))}`;
    // Another list than the open one leaves the table as it is.
    const then = () => { if (id === now()) redraw(); };
    if (!meant.length) return { count: 0, undo: () => Promise.resolve(true) };
    if (!(await change(path(meant), included ? "PUT" : "DELETE", then))) return null;
    // Back in their old places, where they were taken off.
    return { count: meant.length, undo: () => (included ? change(path(meant), "DELETE", then) : change(`${path(before)}&first`, "PUT", then)) };
  }

  /** A new list with these stocks. The table stays as it is. */
  async function make(symbols: readonly string[]): Promise<(Change & { name: string }) | null> {
    if (!(await change(create(), "PUT", redraw))) return null;
    const { id, name } = all().at(-1)!, remove = () => change(`watch/${id}`, "DELETE", redraw);
    const filled = await put(id, symbols, true);
    if (!filled) {
      await remove();
      return null;
    }
    // What was put into it since then stays, and so the list does.
    const others = () => all().find((l) => l.id === id)?.symbols.some((s) => !symbols.includes(s));
    return { name, count: symbols.length, undo: () => (others() ? filled.undo() : remove()) };
  }

  return { put, make };
}
