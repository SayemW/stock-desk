// The server itself: the page's files, and its data under /api. Everything passes the gate first.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { db } from "./db.ts";
import { HttpError, Limited } from "./fetch.ts";
import { homeGate, onlineGate } from "./gate.ts";
import type { Online } from "./online.ts";
import { hurry, pageFiles, sendJson, visitorLimits, type VisitorLimits } from "./outside.ts";
import { currentNight, homeFile } from "./ready-home.ts";
import { api } from "./routes.ts";
import { initSessions, type Person } from "./sessions.ts";

const DIST = resolve(import.meta.dirname, "../../dist");
const files = pageFiles(DIST);

/** What to log and to say of an error nobody foresaw. At a public address it says nothing of its text, which may hold what was sent. */
function unforeseen(error: unknown, isOnline: boolean): { log: unknown; say: string } {
  if (!isOnline) return { log: error, say: (error as Error).message };
  // The one error of ours that isn't an HttpError and that a visitor can meet.
  if (error instanceof Error && /^No prices for \S+$/.test(error.message)) return { log: error.message, say: error.message };
  const { name, stack = "" } = error instanceof Error ? error : new Error();
  return { log: [name, ...stack.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 5)].join("\n"), say: "Something went wrong. Please try again." };
}

/** /n/current, or a file as in /n/NIGHT/stock/AAPL. */
function ready(pathname: string): Promise<unknown> {
  const [, , night = "", ...path] = pathname.split("/").map(decodeURIComponent);
  return night === "current" && !path.length ? currentNight() : homeFile(night, path.join("/"));
}

async function answer(req: IncomingMessage, res: ServerResponse, url: URL, who: { person: Person | null; limits: VisitorLimits | null }, job = () => api(req, url, who.person)) {
  try {
    // At home there's nobody to hold back.
    await sendJson(req, res, await (who.limits ? who.limits.run(req, who.person?.id ?? null, job) : job()), { path: url.pathname });
  } catch (error) {
    const { log, say } = error instanceof HttpError ? { log: error, say: error.message } : unforeseen(error, who.limits !== null);
    const status = error instanceof HttpError ? error.status : error instanceof URIError ? 400 : 502;
    if (status >= 500 && !(error instanceof Limited)) console.error(url.pathname, log);
    await sendJson(req, res, { error: say }, { path: url.pathname, status, headers: error instanceof Limited ? { "retry-after": String(error.seconds) } : {} });
  }
}

/** `online` is null for the app on one's own computer, which listens on `host`. */
export function makeServer(online: Online | null, host: string): Server {
  if (online) initSessions(db);
  const gate = online ? onlineGate(online, db, DIST) : homeGate(host), limits = online ? visitorLimits() : null;

  async function handle(req: IncomingMessage, res: ServerResponse) {
    // Joined rather than resolved, so that a path like "//" stays a path.
    const url = URL.parse(`http://localhost${req.url}`);
    if (!url) {
      res.writeHead(400).end("Bad request");
      return;
    }
    limits?.admit(req, url.pathname);
    const person = await gate(req, res, url);
    if (person === undefined) return;
    if (url.pathname === "/auth/me") res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ signIn: false, id: null, name: null }));
    else if (url.pathname.startsWith("/api/")) await answer(req, res, url, { person, limits });
    // Only at home: at a public address nobody but the host gives these out.
    else if (url.pathname.startsWith("/n/") && !online) await answer(req, res, url, { person, limits }, () => ready(url.pathname));
    else await files(req, res, url.pathname);
  }

  return hurry(createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (error instanceof Limited) return void res.writeHead(error.status, { "retry-after": String(error.seconds), "cache-control": "no-store" }).end(error.message);
      console.error("Couldn't answer:", unforeseen(error, online !== null).log);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  }));
}
