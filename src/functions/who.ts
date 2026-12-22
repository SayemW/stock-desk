// Who is asking: put before a route, by the ticket alone or by the session in the database.
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import type { Limits } from "./limits.ts";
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

/** Set by the host itself; `X-Forwarded-For` can be written by anybody. */
const addressOf = (c: Context) => c.req.header("cf-connecting-ip");

export function whoAsks(sessions: Sessions, tickets: Tickets, limits: Limits) {
  /** Before what asks the database for whoever comes: at most so much from one address. */
  const byAddress: MiddlewareHandler = async (c, next) => {
    await limits.address(addressOf(c));
    await next();
  };

  /** Always asks the database, so signing out counts at once. */
  const session = (isLeaving: boolean): MiddlewareHandler<Asking> => async (c, next) => {
    await limits.address(addressOf(c));
    const person = await sessions.find(sessionToken(c));
    if (!person) refuse(401, "Please sign in.");
    checkMeant(c, person);
    if (!isLeaving) await limits.day(person.id);
    await limits.person(person.id);
    c.set("person", person.id);
    await next();
  };

  /** For files: the database is asked only when the ticket has run out. There's a new one then, unless the day is used up. */
  const byTicket: MiddlewareHandler<Asking> = async (c, next) => {
    let id = await tickets.read(getCookie(c, TICKET, "host") ?? ""), renewed = "";
    if (id === null) {
      await limits.address(addressOf(c));
      id = (await sessions.find(sessionToken(c)))?.id ?? null;
      if (id === null) refuse(401, "Please sign in.");
      await limits.day(id);
      renewed = await tickets.make(id);
    }
    await limits.person(id);
    c.set("person", id);
    await next();
    if (renewed) keepTicket(c, renewed);
  };
  return {
    byAddress,
    byTicket,
    /** For a person's own things. */
    bySession: session(false),
    /** For signing out and deleting the account, which one can do however much of the day is used up. */
    byLeaving: session(true),
  };
}
