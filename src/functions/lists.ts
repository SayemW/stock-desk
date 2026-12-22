// The lists of stocks. Each is one of a person's things, so they are kept, limited and deleted with those.
import { rows, type Database } from "./d1.ts";
import { drop, keep, most, MOST_STOCKS, STALE, type Given } from "./own.ts";
import { Refused } from "./refused.ts";
import type { Watchlist } from "../shared/types.ts";

/** What everybody begins with, and what a visitor sees. */
export const STARTER = { name: "Watchlist", symbols: ["NVDA", "AAPL", "MSFT", "AMZN", "META", "GOOGL", "AVGO", "TSLA", "LLY", "COST", "NFLX", "PLTR"] };
export const starterList: Given = { kind: "list", item: "1", value: STARTER };

/** `changed` tells whether it's still the one that was read. */
type Kept = Watchlist & { changed: number };

export async function readLists(db: Database, person: string): Promise<Kept[]> {
  const found = await rows(db, "SELECT item, value, changed FROM own WHERE person = ?1 AND kind = 'list' AND value IS NOT NULL", person);
  return found.map((r) => ({ ...(JSON.parse(String(r.value)) as Omit<Watchlist, "id">), id: Number(r.item), changed: Number(r.changed) })).sort((a, b) => a.id - b.id);
}

interface Members { id: number; symbols: string[]; included: boolean; first?: boolean }

export type Change =
  | { make: string; copy?: number }
  | { id: number; rename: string }
  | { id: number; remove: true }
  | Members;

function named(name: string, lists: readonly Kept[], id?: number): string {
  name = name.trim();
  if (!name || name.length > 60) throw new Refused(400, "Enter a name of 1–60 characters");
  if (lists.some((l) => l.id !== id && l.name.toLowerCase() === name.toLowerCase())) throw new Refused(409, "Name already in use");
  return name;
}

/** `first` puts them at the beginning, in their order, and what else the list has behind them. */
function withStocks(list: Kept, { symbols, included, first }: Members): string[] {
  if (!included) return list.symbols.filter((s) => !symbols.includes(s));
  const all = [...new Set(first ? [...symbols, ...list.symbols] : [...list.symbols, ...symbols])];
  if (all.length > Math.max(MOST_STOCKS, list.symbols.length)) throw new Refused(413, `A list has room for ${MOST_STOCKS} stocks`);
  return all;
}

async function once(db: Database, person: string, change: Change, now: number): Promise<void> {
  const lists = await readLists(db, person);
  const put = (id: number, value: Omit<Watchlist, "id">, seen: number) => keep(db, person, { kind: "list", item: String(id), value }, { now, seen });
  if ("make" in change) {
    const name = named(change.make, lists);
    if (lists.length >= most("list")) throw new Refused(413, `No more than ${most("list")} lists can be kept`);
    const source = lists.find(l => l.id === change.copy);
    if (change.copy !== undefined && !source) throw new Refused(404, "List no longer exists. Reload to refresh.");
    // A number that no list had before, also none that was deleted: the time is past all of them.
    await put(Math.max(now, (lists.at(-1)?.id ?? 0) + 1), { name, symbols: source?.symbols ?? [] }, 0);
    return;
  }
  const list = lists.find((l) => l.id === change.id);
  if (!list) throw new Refused(404, "List no longer exists. Reload to refresh.");
  if ("remove" in change) {
    if (lists.length === 1) throw new Refused(409, "Keep at least one list");
    await drop(db, person, "list", String(list.id), now);
  } else if ("rename" in change) {
    await put(list.id, { name: named(change.rename, lists, list.id), symbols: list.symbols }, list.changed);
  } else {
    const symbols = withStocks(list, change);
    if (symbols.join() !== list.symbols.join()) await put(list.id, { name: list.name, symbols }, list.changed);
  }
}

/** Makes one change to the lists. If another browser changed the same list just then, it's made to that one's result. */
export async function changeLists(db: Database, person: string, change: Change, now = Date.now()): Promise<Watchlist[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      // A little later each time, for a new list's number.
      await once(db, person, change, now + attempt - 1);
      return (await readLists(db, person)).map(({ id, name, symbols }) => ({ id, name, symbols }));
    } catch (error) {
      if (!(error instanceof Refused && error.message === STALE) || attempt === 4) throw error;
    }
  }
}
