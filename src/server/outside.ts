// The side of the server that visitors see: who asks and how much, and how answers are sent.
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { isIP } from "node:net";
import { extname, resolve } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import { HttpError, Limited } from "./fetch.ts";
import { allowance, asVisitor, longest } from "./limits.ts";

const THIS_MACHINE = /^(?:::1|(?:::ffff:)?127\..*)$/;

/** An address as one visitor's: of version 6 only the first half, as a visitor has all that begin with it. */
function plainAddress(address: string): string {
  const bare = address.replace(/%.*$/, "").replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIP(bare) !== 6) return bare;
  const [head = "", tail = ""] = new URL(`http://[${bare}]`).hostname.slice(1, -1).split("::");
  const first = head.split(":").filter(Boolean), last = tail.split(":").filter(Boolean);
  return [...first, ...Array<string>(8 - first.length - last.length).fill("0"), ...last].slice(0, 4).join(":");
}

/** Whom a request comes from. Only a proxy on this machine is believed about it, and only what it wrote itself, at the end. */
export function addressOf(req: IncomingMessage): string {
  const direct = req.socket.remoteAddress ?? "", told = req.headers["x-forwarded-for"];
  const passed = THIS_MACHINE.test(direct) && told ? String(told).split(",").at(-1)!.trim() : "";
  return plainAddress(isIP(passed) ? passed : direct);
}

const requests = allowance({ burst: 300, perSecond: 10 });
const signingIn = allowance({ burst: 20, perSecond: 0.1 });

/** Runs `job` for a visitor, and the person if known, unless they ask too much. */
export function forVisitor<T>(req: IncomingMessage, person: string | null, job: () => T): T {
  const names = [`address ${addressOf(req)}`, ...(person === null ? [] : [`person ${person}`])];
  const seconds = longest(requests, names) || (/^\/auth\//.test(req.url ?? "") ? longest(signingIn, names) : 0);
  if (seconds) throw new Limited(429, seconds);
  return asVisitor(names, job);
}

/** Nobody holds a connection for long by sending slowly. */
export function hurry(server: Server) {
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
}

const HEADERS = {
  // Styles are set by the page and by the chart's library; scripts come from this server's files only.
  "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://accounts.google.com",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "same-origin",
};

type Encoding = "br" | "gzip";
/** Smaller answers fit into one packet anyway. */
const WORTH_IT = 1024;

function encodingOf(req: IncomingMessage): Encoding | null {
  const taken = String(req.headers["accept-encoding"] ?? "").split(",").filter((one) => !/;\s*q=0(?:\.0*)?\s*$/.test(one)).map((one) => one.split(";")[0]!.trim());
  return taken.includes("br") ? "br" : taken.includes("gzip") ? "gzip" : null;
}

const brotli = promisify(brotliCompress), zip = promisify(gzip);
/** `effort` goes from 1 to 9. */
const compressed = (body: Buffer, encoding: Encoding, effort: number): Promise<Buffer> =>
  encoding === "br" ? brotli(body, { params: { [constants.BROTLI_PARAM_QUALITY]: effort, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }) : zip(body, { level: effort });

const tagOf = (body: Buffer) => `W/"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"`;
const has = (req: IncomingMessage, tag: string) => String(req.headers["if-none-match"] ?? "").split(",").some((one) => one.trim() === tag);

/** The browser keeps it, but asks each time whether it's still right. */
const KEEP = "private, no-cache", KEEP_NOT = "no-store";

/** The answers of /api that are the same for everybody. A name that isn't here is never kept by the browser. */
const SAME_FOR_ALL = new Set(["ratings", "company-ratings", "measures", "market", "groups", "reports", "history", "company", "financials", "industry", "news", "owners", "row"]);

interface Answer { status?: number; headers?: Record<string, string> }

/** Whether an answer of /api may be kept: only what is the same for everybody. */
const mayKeep = (req: IncomingMessage, status: number) => status === 200 && req.method === "GET" && SAME_FOR_ALL.has((req.url ?? "").split(/[/?]/)[2] ?? "");

/** The encoding for a body, and what says so. */
function packing(req: IncomingMessage, body: Buffer) {
  const encoding = body.length < WORTH_IT ? null : encodingOf(req);
  return { encoding, says: encoding ? { "content-encoding": encoding } : {} };
}

/** Sends what a route of /api gave. Whoever may not have it has to be turned away before: a 304 is an answer too. */
export async function sendJson(req: IncomingMessage, res: ServerResponse, value: unknown, { status = 200, headers = {} }: Answer = {}) {
  const body = Buffer.from(JSON.stringify(value) ?? "null"), tag = mayKeep(req, status) ? tagOf(body) : null;
  const all = { ...HEADERS, ...headers, vary: "accept-encoding", ...(tag ? { "cache-control": KEEP, etag: tag } : { "cache-control": KEEP_NOT }) };
  if (tag && has(req, tag)) return void res.writeHead(304, all).end();
  const { encoding, says } = packing(req, body), sent = encoding ? await compressed(body, encoding, 4) : body;
  res.writeHead(status, { ...all, ...says, "content-type": "application/json", "content-length": sent.length }).end(sent);
}

/** Ours to say as it is; anything else may name what's no visitor's business. */
const plain = (error: unknown) => error instanceof HttpError || (error instanceof Error && /^No prices for \S+$/.test(error.message));

/** Sends what went wrong. `online`: to visitors, who get no more than a plain line about what wasn't foreseen. */
export async function sendError(req: IncomingMessage, res: ServerResponse, error: unknown, online: boolean) {
  const status = error instanceof HttpError ? error.status : 502, message = error instanceof Error ? error.message : "";
  // Without the query, and without what an error of Node's carries along, such as the headers of a request.
  if (status >= 500 && !(error instanceof Limited)) console.error((req.url ?? "").split("?")[0], error instanceof Error ? error.stack : "failed");
  const text = online && !plain(error) ? "Something went wrong. Please try again in a moment." : message;
  await sendJson(req, res, { error: text }, { status, headers: error instanceof Limited ? { "retry-after": String(error.seconds) } : {} });
}

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".map": "application/json" };

interface Kept { stamp: string; body: Buffer; tag: string; made: Partial<Record<Encoding, Promise<Buffer>>> }

/** The page's files, each read and compressed once until it changes. */
export function pageFiles(folder: string) {
  const kept = new Map<string, Kept>();

  async function read(path: string): Promise<Kept | null> {
    const found = await stat(path).catch(() => null), before = kept.get(path);
    if (!found?.isFile()) return null;
    const stamp = `${found.mtimeMs} ${found.size}`;
    if (before?.stamp === stamp) return before;
    const body = await readFile(path), next = { stamp, body, tag: tagOf(body), made: {} };
    kept.set(path, next);
    return next;
  }

  return async (req: IncomingMessage, res: ServerResponse, path: string) => {
    const place = resolve(folder, `.${path === "/" ? "/index.html" : path}`), type = TYPES[extname(place)];
    const file = type && place.startsWith(`${folder}/`) ? await read(place) : null;
    if (!file) return void res.writeHead(404, HEADERS).end("Not found");
    const headers = { ...HEADERS, "cache-control": KEEP, etag: file.tag, vary: "accept-encoding" };
    if (has(req, file.tag)) return void res.writeHead(304, headers).end();
    const { encoding, says } = packing(req, file.body);
    const sent = encoding ? await (file.made[encoding] ??= compressed(file.body, encoding, 9)) : file.body;
    res.writeHead(200, { ...headers, "content-type": `${type}; charset=utf-8`, "content-length": sent.length, ...says });
    res.end(req.method === "HEAD" ? undefined : sent);
  };
}
