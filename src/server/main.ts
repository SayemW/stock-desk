// The server: the page's files, and its data under /api.
import { createReadStream, existsSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve } from "node:path";
import { BULK, HOST, PORT, SEC_CONTACT } from "./config.ts";
import { HttpError } from "./fetch.ts";
import { rank, refresh } from "./refresh.ts";
import { buildReports } from "./reports.ts";
import { api } from "./routes.ts";
import { allSymbols } from "./symbols.ts";

const DIST = resolve(import.meta.dirname, "../../dist");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".map": "application/json" };

async function answer(req: IncomingMessage, res: ServerResponse, url: URL) {
  try {
    const body = JSON.stringify(await api(req, url));
    res.writeHead(200, { "content-type": "application/json" }).end(body);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 502;
    if (status >= 500) console.error(url.pathname, error);
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error: (error as Error).message }));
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

createServer((req, res) => {
  // Joined rather than resolved, so that a path like "//" stays a path.
  const url = URL.parse(`http://localhost${req.url}`);
  if (!url) res.writeHead(400).end("Bad request");
  else if (url.pathname.startsWith("/api/")) void answer(req, res, url);
  else sendFile(res, url.pathname);
}).listen(PORT, HOST, () => {
  console.log(`Stock desk is at http://localhost:${PORT}`);
  if (!SEC_CONTACT) console.log("Tip: set SEC_CONTACT to your email address if company figures are missing (see the README).");
  // From the prices kept from last time, so the reports don't wait for the download.
  void allSymbols().then(buildReports, () => {});
  // And the rankings, the same way.
  void rank().catch((error) => console.error("Couldn't work out the rankings:", error.message));
  if (BULK) {
    void refresh();
    setInterval(() => void refresh(), 3_600_000).unref();
  }
  allSymbols().then(
    (s) => console.log(`${s.length} US stocks to search.`),
    (e) => console.error("Couldn't get the symbol list:", e.message),
  );
});
