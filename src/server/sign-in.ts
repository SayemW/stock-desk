// Signing in with Google: what the app answers under /auth/, and the cookies.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import type { HttpError } from "./fetch.ts";
import { makeGoogle, type Message, type UnderWay } from "./google.ts";
import { checkMeant } from "./meant-for.ts";
import { ruleOf, type Online } from "./online.ts";
import { beginSession, endSession, forget, SESSION_DAYS, type Person } from "./sessions.ts";

// The __Host- in front makes the browser hold them to https and to this host alone.
const SESSION = "__Host-session";
const UNDER_WAY = "__Host-signing-in";
const KEEP = "Path=/; Secure; HttpOnly; SameSite=Lax";
/** How long one may take at Google's page, in seconds. */
const PATIENCE = 600;

export function cookie(req: IncomingMessage, name: string): string {
  for (const part of req.headers.cookie?.split(";") ?? []) {
    const at = part.indexOf("=");
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return "";
}
export const sessionToken = (req: IncomingMessage) => cookie(req, SESSION);

const set = (name: string, value: string, seconds: number) => `${name}=${value}; Max-Age=${seconds}; ${KEEP}`;

/** A place in this app to go on at; its first page for anything that leads elsewhere. */
export function placeWithin(address: string, to: string | null): string {
  const url = to?.startsWith("/") ? URL.parse(to, address) : null;
  return url?.origin === address && !url.pathname.startsWith("//") ? url.pathname + url.search : "/";
}

/** A sign-in under way, kept in the browser that began it, and the place to go on at. */
type Begun = UnderWay & { to: string };

function readBegun(text: string): Begun | null {
  try {
    const found = JSON.parse(Buffer.from(text, "base64url").toString()) as Partial<Begun> | null;
    const parts = [found?.state, found?.nonce, found?.verifier, found?.to];
    return parts.every((p) => typeof p === "string" && p) ? (found as Begun) : null;
  } catch {
    return null;
  }
}

/** Answers an address under /auth/. */
export type SignIn = (req: IncomingMessage, res: ServerResponse, url: URL, person: Person | null) => Promise<void>;

export function makeSignIn(online: Online, db: DatabaseSync, showPage: (res: ServerResponse, message: Message) => void): SignIn {
  const google = makeGoogle(online);

  function go(res: ServerResponse, to: string, cookies: string[]) {
    res.writeHead(303, { location: to, "set-cookie": cookies }).end();
  }

  async function start(res: ServerResponse, to: string | null) {
    const { at, way } = await google.begin();
    const begun: Begun = { ...way, to: placeWithin(online.address, to) };
    go(res, at, [set(UNDER_WAY, Buffer.from(JSON.stringify(begun)).toString("base64url"), PATIENCE)]);
  }

  async function finish(req: IncomingMessage, res: ServerResponse, url: URL) {
    const begun = readBegun(cookie(req, UNDER_WAY));
    // Used once, whatever comes of it.
    const done = set(UNDER_WAY, "", 0);
    const came = begun ? await google.whoCame(url, begun) : "failed";
    if (!begun || typeof came === "string") {
      res.setHeader("set-cookie", done);
      showPage(res, typeof came === "string" ? came : "failed");
      return;
    }
    endSession(db, sessionToken(req));
    go(res, placeWithin(online.address, begun.to), [done, set(SESSION, beginSession(db, came, ruleOf(online)), SESSION_DAYS * 86_400)]);
  }

  async function answer(req: IncomingMessage, res: ServerResponse, url: URL, person: Person | null) {
    const asks = `${req.method} ${url.pathname}`;
    const signOut = () => res.writeHead(204, { "set-cookie": set(SESSION, "", 0) }).end();
    if (asks === "GET /auth/me") res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ signIn: true, id: null, name: null, ...person }));
    else if (asks === "GET /auth/start") await start(res, url.searchParams.get("to"));
    else if (asks === "GET /auth/back") await finish(req, res, url);
    else if (asks === "POST /auth/out") {
      endSession(db, sessionToken(req));
      signOut();
    } else if (asks === "POST /auth/forget") {
      try {
        checkMeant(req, person, true);
      } catch (error) {
        const { status, message } = error as HttpError;
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error: message }));
        return;
      }
      forget(db, person!.id);
      signOut();
    } else res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }

  return async (req, res, url, person) => {
    try {
      await answer(req, res, url, person);
    } catch (error) {
      // The kind of fault only: its text may hold what Google sent back.
      console.error(url.pathname, error instanceof Error ? `${error.name} ${String((error as { code?: unknown }).code ?? "")}` : "failed");
      res.setHeader("set-cookie", set(UNDER_WAY, "", 0));
      showPage(res, "failed");
    }
  };
}
