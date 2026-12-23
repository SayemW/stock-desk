// Stands before everything the server answers: whether a request may come in at all, and whose it is.
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { MESSAGES, type Message } from "./google.ts";
import { PAGE_RULES, STREAM_PAGE, STREAM_RULES } from "../shared/page-rules.ts";
import { isLocalName, ruleOf, type Online } from "./online.ts";
import { LOCAL, personOf, type Person } from "./sessions.ts";
import { makeSignIn, placeWithin, sessionToken } from "./sign-in.ts";

/** Whose request it is, null for a visitor who may look; undefined if the gate has answered it itself. */
export type Gate = (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<Person | null | undefined>;

const reads = (req: IncomingMessage) => req.method === "GET" || req.method === "HEAD";

function refuse(res: ServerResponse, status: number, error: string): undefined {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ error }));
}

const cameThroughProxy = ({ headers }: IncomingMessage) =>
  Object.keys(headers).some((name) => name === "forwarded" || name === "x-real-ip" || name.startsWith("x-forwarded-"));

const hostOf = (req: IncomingMessage) => URL.parse(`http://${req.headers.host}`);

/**
 * The app on one's own computer. If the settings of a public server got lost, this is what would
 * start there, so it doesn't answer what comes from outside. With `HOST` set to more than this
 * machine, others at home are meant to reach it by its address there.
 */
export function homeGate(host: string): Gate {
  const alone = isLocalName(host.includes(":") ? `[${host}]` : host);
  return async (req, res) => {
    const asked = hostOf(req);
    if (cameThroughProxy(req) || (alone && !(asked && isLocalName(asked.hostname)))) return refuse(res, 403, "Sign-in isn't set up.");
    const { origin } = req.headers;
    if (!reads(req) && origin !== undefined && URL.parse(origin)?.host !== asked?.host) return refuse(res, 403, "That came from another site.");
    if (req.url === STREAM_PAGE) res.setHeader("content-security-policy", STREAM_RULES);
    return LOCAL;
  };
}

const SAFE = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "content-security-policy": PAGE_RULES,
};

/** The headers of an address: the frame with Yahoo's stream has rules of its own. */
export const safeFor = (path: string) => (path === STREAM_PAGE ? { ...SAFE, "content-security-policy": STREAM_RULES } : SAFE);

/** What the page before signing in needs and links to, and the frame, which has no cookies to be known by. None of it holds a price or anything of a person's. */
const OPEN = new Set([STREAM_PAGE, "/stream.js", "/sign-in.js", "/privacy.html", "/style.css", "/logo.svg", "/favicon.svg", "/icon-180.png", "/icon-512.png", "/app.webmanifest"]);

/** The app at a public address, where people sign in. */
export function onlineGate(online: Online, db: DatabaseSync, dist: string): Gate {
  const rule = ruleOf(online);
  const page = readFileSync(join(dist, "sign-in.html"), "utf8");
  const showPage = (res: ServerResponse, status: number, message?: Message, to = "/"): undefined => {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
      .end(page.replace('<p role="status">', `$&${message ? MESSAGES[message] : ""}`).replace("/auth/start?to=/", `/auth/start?to=${encodeURIComponent(to)}`));
  };
  const signIn = makeSignIn(online, db, (res, message) => { showPage(res, message === "notInvited" ? 403 : 400, message); });

  /** A change has to come from the app's own page. */
  const isOwn = ({ headers }: IncomingMessage) => headers.origin === online.address && (headers["sec-fetch-site"] ?? "same-origin") === "same-origin";

  return async (req, res, url) => {
    for (const [name, value] of Object.entries(safeFor(url.pathname))) res.setHeader(name, value);
    // Nothing of one person's may be shown to the next by the browser or something on the way.
    res.setHeader("cache-control", url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/") ? "no-store" : "private, no-cache");
    if (!reads(req) && !isOwn(req)) return refuse(res, 403, "That came from another site.");
    const token = sessionToken(req);
    const person = token ? personOf(db, token, rule) : null;
    if (url.pathname.startsWith("/auth/")) {
      await signIn(req, res, url, person);
      return undefined;
    }
    if (person || online.who === "anyone" || OPEN.has(url.pathname)) return person;
    if (url.pathname.startsWith("/api/") || !reads(req)) return refuse(res, 401, "Please sign in.");
    return showPage(res, 401, undefined, placeWithin(online.address, url.pathname + url.search));
  };
}
