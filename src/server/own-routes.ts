// Reading and changing what a person keeps: /api/own, and /api/own/KIND/ITEM.
import type { IncomingMessage } from "node:http";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { change, changes, drop, keep, take } from "./own.ts";
import { checkMeant, signInFirst } from "./meant-for.ts";
import { isPerson, type Person } from "./sessions.ts";

type Body = () => Promise<unknown>;

function ownerOf(req: IncomingMessage, person: Person | null): number {
  if (!person) throw signInFirst();
  // Without signing in all this stays in the browser, as it always has.
  if (!person.id) throw new HttpError(404, "Not found");
  checkMeant(req, person, true);
  return person.id;
}

/** What was sent. The account may be deleted while it comes in, and nothing may be kept for it then. */
async function sent(owner: number, body: Body): Promise<unknown> {
  const value = await body();
  if (!isPerson(db, owner)) throw signInFirst();
  return value;
}

/** GET what changed `since`; PUT many changes at once; POST what a browser takes along when its person signs in. */
export async function own(req: IncomingMessage, person: Person | null, query: URLSearchParams, body: Body) {
  const owner = ownerOf(req, person);
  if (req.method === "POST" || req.method === "PUT") {
    const items = ((await sent(owner, body)) as { items?: unknown } | null)?.items;
    if (!Array.isArray(items) || items.some((i) => typeof i !== "object" || i === null)) throw new HttpError(400, "Send the items");
    if (req.method === "PUT") return change(db, owner, items as Parameters<typeof change>[2]);
    take(db, owner, items as Parameters<typeof take>[2]);
    return changes(db, owner);
  }
  if (req.method !== "GET") throw new HttpError(405, "Not allowed");
  const since = Number(query.get("since") ?? 0);
  if (!Number.isSafeInteger(since) || since < 0) throw new HttpError(400, "`since` is a number from an earlier answer");
  return changes(db, owner, since);
}

/** PUT one item's value, or DELETE it. */
export async function ownItem(req: IncomingMessage, person: Person | null, { kind, item }: { kind: string; item: string }, body: Body) {
  const owner = ownerOf(req, person);
  if (req.method === "PUT") return keep(db, owner, { kind, item, value: await sent(owner, body) });
  if (req.method === "DELETE") return drop(db, owner, kind, item);
  throw new HttpError(405, "Not allowed");
}
