// The server itself: the page's files, and its data under /api. Everything passes the gate first.
import { createReadStream, existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, resolve } from "node:path";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { homeGate, onlineGate } from "./gate.ts";
import type { Online } from "./online.ts";
import { api } from "./routes.ts";
import { initSessions, type Person } from "./sessions.ts";

const DIST = resolve(import.meta.dirname, "../../dist");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".map": "application/json" };

/** What to log and to say of an error nobody foresaw. At a public address it says nothing of its text, which may hold what was sent. */
function unforeseen(error: unknown, isOnline: boolean): { log: unknown; say: string } {
  if (!isOnline) return { log: error, say: (error as Error).message };
  const { name, stack = "" } = error instanceof Error ? error : new Error();
  return { log: [name, ...stack.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 5)].join("\n"), say: "Something went wrong. Please try again." };
}

async function answer(req: IncomingMessage, res: ServerResponse, url: URL, who: { person: Person | null; isOnline: boolean }) {
  try {
    const body = JSON.stringify(await api(req, url, who.person));
    res.writeHead(200, { "content-type": "application/json" }).end(body);
  } catch (error) {
    const { log, say } = error instanceof HttpError ? { log: error, say: error.message } : unforeseen(error, who.isOnline);
    const status = error instanceof HttpError ? error.status : error instanceof URIError ? 400 : 502;
    if (status >= 500) console.error(url.pathname, log);
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error: say }));
  }
}

function sendFile(res: ServerResponse, path: string) {
  const file = resolve(DIST, `.${path === "/" ? "/index.html" : path}`);
  const type = TYPES[extname(file)];
  if (!file.startsWith(`${DIST}/`) || !type || !existsSync(file)) {
    res.writeHead(404).end("Not found");
    return;
  }
  res.writeHead(200, { "content-type": `${type}; charset=utf-8` });
  createReadStream(file).pipe(res);
}

/** `online` is null for the app on one's own computer, which listens on `host`. */
export function makeServer(online: Online | null, host: string): Server {
  if (online) initSessions(db);
  const gate = online ? onlineGate(online, db, DIST) : homeGate(host);

  async function handle(req: IncomingMessage, res: ServerResponse) {
    // Joined rather than resolved, so that a path like "//" stays a path.
    const url = URL.parse(`http://localhost${req.url}`);
    if (!url) {
      res.writeHead(400).end("Bad request");
      return;
    }
    const person = await gate(req, res, url);
    if (person === undefined) return;
    if (url.pathname === "/auth/me") res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ signIn: false, id: null, name: null }));
    else if (url.pathname.startsWith("/api/")) await answer(req, res, url, { person, isOnline: online !== null });
    else sendFile(res, url.pathname);
  }

  return createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      console.error("Couldn't answer:", unforeseen(error, online !== null).log);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
}
