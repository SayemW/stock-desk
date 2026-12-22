// Reading and changing the lists of stocks.
import type { IncomingMessage } from "node:http";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { checkMeant, signInFirst } from "./meant-for.ts";
import type { Person } from "./sessions.ts";
import { known } from "./stock.ts";
import { createList, deleteList, readLists, renameList, setMember, STARTER } from "./watchlists.ts";

const GONE = "List no longer exists. Reload to refresh.";

/** Someone else's list gets the same answer as one that isn't there. */
function has(owner: number, id: number) {
  if (!readLists(db, owner).some((l) => l.id === id)) throw new HttpError(404, GONE);
}

async function setStock(owner: number, id: number, symbol: string, adding: boolean) {
  if (!id || !symbol) throw new HttpError(400, "Choose a list and symbol");
  if (adding) await known(symbol);
  // The list may have been deleted in the meantime.
  has(owner, id);
  setMember(db, owner, id, symbol, adding);
}

/** Renames list `id`, or makes a new one without it. */
function nameList(owner: number, id: number, given: string | null, copy: string | null) {
  const name = given?.trim();
  if (!name || name.length > 60) throw new HttpError(400, "Enter a name of 1–60 characters");
  if (readLists(db, owner).some((l) => l.id !== id && l.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, "Name already in use");
  if (id) renameList(db, owner, id, name);
  else if (copy === null) createList(db, owner, name);
  else {
    const source = Number(copy);
    has(owner, source);
    db.exec("SAVEPOINT duplicate_list");
    try {
      const target = createList(db, owner, name);
      db.prepare("INSERT INTO watchlist_members(list_id, symbol) SELECT ?, symbol FROM watchlist_members WHERE list_id = ? ORDER BY id").run(target, source);
      db.exec("RELEASE duplicate_list");
    } catch (error) {
      db.exec("ROLLBACK TO duplicate_list; RELEASE duplicate_list");
      throw error;
    }
  }
}

function removeList(owner: number, id: number) {
  if (!id || readLists(db, owner).length <= 1) throw new HttpError(409, "Keep at least one list");
  deleteList(db, owner, id);
}

/** What a visitor sees, who has no lists: the one that everybody begins with. */
const FOR_VISITORS = [{ id: 0, name: "Watchlist", symbols: STARTER }];

/** GET reads; PUT adds a stock with `symbol`, or makes or renames a list with `name`; DELETE removes either. */
export async function lists(req: IncomingMessage, person: Person | null, arg: string | undefined, query: URLSearchParams) {
  checkMeant(req, person);
  if (req.method === "GET") return person ? readLists(db, person.id) : FOR_VISITORS;
  if (req.method !== "PUT" && req.method !== "DELETE") throw new HttpError(405, "Not allowed");
  if (!person) throw signInFirst();
  const owner = person.id, id = Number(arg ?? 0);
  if (arg) has(owner, id);
  const symbol = query.get("symbol");
  if (symbol !== null) await setStock(owner, id, symbol, req.method === "PUT");
  else if (req.method === "PUT") nameList(owner, id, query.get("name"), query.get("copy"));
  else removeList(owner, id);
  return readLists(db, owner);
}
