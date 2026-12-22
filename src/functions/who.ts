// Who is asking: put before a route, by the ticket alone or by the session in the database.
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { SESSION_DAYS, type Person, type Sessions } from "./sessions.ts";
import { TICKET_SECONDS, type Tickets } from "./ticket.ts";

/** What a route finds in Hono's context after one of the checks. */
export interface Asking {
  Variables: { person: string };
}

export const COOKIE = { httpOnly: true, sameSite: "Lax", prefix: "host", secure: true, path: "/" } as const;
const SESSION = "session";
const TICKET = "ticket";

export const sessionToken = (c: Context) => getCookie(c, SESSION, "host") ?? "";
export const keepSession = (c: Context, token: string) => setCookie(c, SESSION, token, { ...COOKIE, maxAge: SESSION_DAYS * 86_400 });
const keepTicket = (c: Context, ticket: string) => setCookie(c, TICKET, ticket, { ...COOKIE, maxAge: TICKET_SECONDS });

/** Both, so that a browser that signed out opens nothing any more. */
export function dropCookies(c: Context) {
  for (const name of [SESSION, TICKET]) deleteCookie(c, name, COOKIE);
}

/** Whatever a route says: what only a person signed in may see is kept by nothing on the way to them. */
function keepPrivate(c: Context) {
  if (!/\b(private|no-store)\b/.test(c.res.headers.get("cache-control") ?? "")) c.header("cache-control", "private, no-cache");
}

function refuse(status: 400 | 401 | 403 | 412, error: string): never {
  throw new HTTPException(status, { res: Response.json({ error }, { status, headers: { "cache-control": "no-store" } }) });
}

/**
 * Tabs share one cookie. If Ann signs out in one and Ben signs in, another tab may still hold Ann's
 * things, so with `X-Person` the page says for whom it asks. Every change needs it.
 */
function checkMeant(c: Context, person: Person) {
  const meant = c.req.header("x-person");
  if (meant === undefined && c.req.method !== "GET" && c.req.method !== "HEAD") refuse(400, "Say for whom: X-Person");
  if (meant !== undefined && meant !== person.id) refuse(412, "Someone else has signed in here. Reload the page.");
}

/** A change has to come from the app's own page. To stand before every route. */
export function fromOwnPage(address: string): MiddlewareHandler {
  return async (c, next) => {
    const reads = c.req.method === "GET" || c.req.method === "HEAD";
    if (!reads && (c.req.header("origin") !== address || (c.req.header("sec-fetch-site") ?? "same-origin") !== "same-origin")) refuse(403, "That came from another site.");
    await next();
  };
}

export function whoAsks(sessions: Sessions, tickets: Tickets) {
  /** For a person's own things: always asks the database, so signing out counts at once. */
  const bySession: MiddlewareHandler<Asking> = async (c, next) => {
    const person = await sessions.find(sessionToken(c));
    if (!person) refuse(401, "Please sign in.");
    checkMeant(c, person);
    c.set("person", person.id);
    await next();
  };

  /** For files: the database is asked only when the ticket has run out, and there's a new one then. */
  const byTicket: MiddlewareHandler<Asking> = async (c, next) => {
    let id = await tickets.read(getCookie(c, TICKET, "host") ?? ""), renewed = "";
    if (id === null) {
      id = (await sessions.find(sessionToken(c)))?.id ?? null;
      if (id === null) refuse(401, "Please sign in.");
      renewed = await tickets.make(id);
    }
    c.set("person", id);
    await next();
    keepPrivate(c);
    if (renewed) keepTicket(c, renewed);
  };
  return { bySession, byTicket };
}
