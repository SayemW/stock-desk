// The server itself: the page's files, and its data under /api. Everything passes the gate first.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { db } from "./db.ts";
import { HttpError, Limited } from "./fetch.ts";
import { homeGate, onlineGate } from "./gate.ts";
import { first } from "./give-way.ts";
import type { Online } from "./online.ts";
import { hurry, pageFiles, sendJson, visitorLimits, type VisitorLimits } from "./outside.ts";
import { currentNight, homeFile } from "./ready-home.ts";
import { api } from "./routes.ts";
import { initSessions, type Person } from "./sessions.ts";
import { isGroup } from "../shared/industry.ts";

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

/** What a set has under a name never changes. */
const KEPT_FOR_GOOD = { "cache-control": "private, max-age=31536000, immutable" };

/** A file of the ready-made set, as in /n/NIGHT/stock/AAPL. */
function ready(pathname: string): Promise<unknown> {
  const [, , night = "", ...path] = pathname.split("/").map(decodeURIComponent);
  return homeFile(night, path.join("/"));
}

/** What the opened stock's chart and figures are made of. */
const OF_OPENED = /^\/(?:api\/(?:history|row|company|financials|intraday)|n\/(?!past\/)[^/]+\/stock)\//;

/** Whether it's such an answer. A past day's and an industry group's aren't: they may wait for what is worked out from all stocks. */
const isOpened = ({ pathname, searchParams }: URL) => OF_OPENED.test(pathname) && !searchParams.has("day") && !isGroup(decodeURIComponent(pathname.split("/").at(-1)!));

interface Way { person: Person | null; limits: VisitorLimits | null; job: () => Promise<unknown>; headers?: Record<string, string> }

async function answer(req: IncomingMessage, res: ServerResponse, url: URL, { person, limits, job, headers }: Way) {
  try {
    // At home there's nobody to hold back.
    const made = () => (limits ? limits.run(req, person?.id ?? null, job) : job()), value = await (isOpened(url) ? first(made) : made());
    // The files of several stocks: the page keeps each by itself.
    if (value instanceof Uint8Array) return void res.writeHead(200, { "content-type": "application/octet-stream", "content-length": value.length, "cache-control": "no-store" }).end(value);
    await sendJson(req, res, value, { path: url.pathname, headers });
  } catch (error) {
    const { log, say } = error instanceof HttpError ? { log: error, say: error.message } : unforeseen(error, limits !== null);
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
    else if (url.pathname.startsWith("/api/")) await answer(req, res, url, { person, limits, job: () => api(req, url, person) });
    else if (url.pathname === "/n/current" && !online) {
      const night = await currentNight();
      res.writeHead(night ? 200 : 404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }).end(night ?? "There is no whole set yet");
    }
    // Only at home: at a public address nobody but the host gives these out.
    else if (url.pathname.startsWith("/n/") && !online) await answer(req, res, url, { person, limits: null, job: () => ready(url.pathname), headers: url.pathname.startsWith("/n/past/") ? {} : KEPT_FOR_GOOD });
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
