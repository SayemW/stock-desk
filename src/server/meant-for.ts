// Tabs share one cookie. If Ann signs out in one and Ben signs in, another tab may still hold Ann's
// things, so the page says for whom it asks, and the server compares that with the session.
import type { IncomingMessage } from "node:http";
import { HttpError } from "./fetch.ts";
import type { Person } from "./sessions.ts";

export const signInFirst = () => new HttpError(401, "Please sign in.");

/** The header `X-Person` holds the person's number, from /auth/me. 412, as 409 is for a list's name in use. */
export function checkMeant(req: IncomingMessage, person: Person | null, needed = false) {
  const meant = req.headers["x-person"];
  if (meant === undefined && !needed) return;
  if (!person) throw signInFirst();
  if (meant === undefined) throw new HttpError(400, "Say for whom: X-Person");
  if (meant !== String(person.id)) throw new HttpError(412, "Someone else has signed in here. Reload the page.");
}
