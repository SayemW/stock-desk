import { createReadStream, existsSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve } from "node:path";
import { HOST, PORT, SEC_CONTACT } from "./config.ts";
import { addToWatch, removeFromWatch, watchList } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { companyFinancials } from "./sec.ts";
import { allSymbols, search } from "./symbols.ts";
import { history } from "./yahoo.ts";
import { priceFigures } from "../shared/series.ts";
import type { Row } from "../shared/types.ts";

const INDEX = "^GSPC";
const DIST = resolve(import.meta.dirname, "../../dist");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".map": "application/json" };

async function known(symbol: string): Promise<string> {
  if (symbol === INDEX || (await allSymbols()).some((s) => s.symbol === symbol)) return symbol;
  throw new HttpError(404, `No US stock with the symbol ${symbol}`);
}

async function row(symbol: string): Promise<Row> {
  const prices = await history(symbol);
  const name = (await allSymbols()).find((s) => s.symbol === symbol)?.name ?? symbol;
  // The price columns still show if SEC can't be reached.
  const figures = await companyFinancials(symbol, prices.splits).catch(() => null);
  const last = figures?.quarters.at(-1);
  return { symbol, name, ...priceFigures(prices.bars), epsChange: last?.epsChange ?? null, salesChange: last?.salesChange ?? null };
}

async function api(req: IncomingMessage, url: URL): Promise<unknown> {
  const [, , what, arg] = url.pathname.split("/").map(decodeURIComponent);
  if (what === "search") return search(await allSymbols(), url.searchParams.get("q") ?? "");
  if (what === "watch") {
    if (req.method === "GET") return watchList();
    // A page from another site can't send these methods here without permission.
    if (req.method === "PUT") addToWatch(await known(arg!));
    else if (req.method === "DELETE") removeFromWatch(arg!);
    else throw new HttpError(405, "Not allowed");
    return watchList();
  }
  const symbol = await known(arg ?? "");
  if (what === "history") return history(symbol);
  if (what === "row") return row(symbol);
  if (what === "financials") return companyFinancials(symbol, (await history(symbol)).splits);
  throw new HttpError(404, "Not found");
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  // Joined rather than resolved, so that a path like "//" stays a path.
  const url = URL.parse(`http://localhost${req.url}`);
  if (!url) {
    res.writeHead(400).end("Bad request");
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    try {
      const body = JSON.stringify(await api(req, url));
      res.writeHead(200, { "content-type": "application/json" }).end(body);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 502;
      if (status >= 500) console.error(url.pathname, error);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error: (error as Error).message }));
    }
    return;
  }
  const file = resolve(DIST, `.${url.pathname === "/" ? "/index.html" : url.pathname}`);
  const type = TYPES[extname(file)];
  if (!file.startsWith(`${DIST}/`) || !type || !existsSync(file)) {
    res.writeHead(404).end("Not found");
    return;
  }
  res.writeHead(200, { "content-type": `${type}; charset=utf-8` });
  createReadStream(file).pipe(res);
}

createServer(handle).listen(PORT, HOST, () => {
  console.log(`Stock desk is at http://localhost:${PORT}`);
  if (!SEC_CONTACT) console.log("Tip: set SEC_CONTACT to your email address if company figures are missing (see the README).");
  allSymbols().then(
    (s) => console.log(`${s.length} US stocks to search.`),
    (e) => console.error("Couldn't get the symbol list:", e.message),
  );
});
