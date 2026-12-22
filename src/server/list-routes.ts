// Reading and changing the lists of stocks.
import type { IncomingMessage } from "node:http";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { known } from "./stock.ts";
import { createList, deleteList, readLists, renameList, setMember } from "./watchlists.ts";

async function setStock(id: number, symbol: string, adding: boolean) {
  if (!id || !symbol) throw new HttpError(400, "Choose a list and symbol");
  if (adding) await known(symbol);
  setMember(db, id, symbol, adding);
}

/** Renames list `id`, or makes a new one without it. */
function nameList(id: number, given: string | null) {
  const name = given?.trim();
  if (!name || name.length > 60) throw new HttpError(400, "Enter a name of 1–60 characters");
  if (readLists(db).some((l) => l.id !== id && l.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, "Name already in use");
  if (id) renameList(db, id, name);
  else createList(db, name);
}

function removeList(id: number) {
  if (!id || readLists(db).length <= 1) throw new HttpError(409, "Keep at least one list");
  deleteList(db, id);
}

/** GET reads; PUT adds a stock with `symbol`, or makes or renames a list with `name`; DELETE removes either. */
export async function lists(req: IncomingMessage, arg: string | undefined, query: URLSearchParams) {
  if (req.method === "GET") return readLists(db);
  if (req.method !== "PUT" && req.method !== "DELETE") throw new HttpError(405, "Not allowed");
  const id = Number(arg ?? 0);
  if (arg && !readLists(db).some((l) => l.id === id)) throw new HttpError(404, "List no longer exists. Reload to refresh.");
  const symbol = query.get("symbol");
  if (symbol !== null) await setStock(id, symbol, req.method === "PUT");
  else if (req.method === "PUT") nameList(id, query.get("name"));
  else removeList(id);
  return readLists(db);
}
