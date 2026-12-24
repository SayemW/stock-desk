// The page and the ready-made files. A file is open to nobody unless its kind is named here: the set
// also holds what only the check of the alerts may read, the last close of every stock.
import { Hono, type Context } from "hono";
import type { Env } from "./app.ts";
import { EXPECTED, makeExpected } from "./evening.ts";
import type { Limits } from "./limits.ts";
import type { Asking, whoAsks } from "./who.ts";
import { joinFiles, MOST_AT_ONCE, readSeveral } from "../shared/several.ts";

/** The kinds that a person signed in may have, below a night's address. */
const GIVEN = /^(first|table|market|reports|splits|groups|(stock|period|index|weeks|group)\/[\^A-Za-z0-9][\w.$^-]*)$/;
const NAME = /^\d{4}-\d\d-\d\d-[\w-]{1,30}$/;
/** What a browser has of a night never changes. */
const FOR_GOOD = "private, max-age=31536000, immutable";

/** Without this the host would zip what is zipped already. Node's own `Response` doesn't know it and needs no telling. */
export const AS_IT_IS = { encodeBody: "manual" };

/** A stored file as the browser gets it: zipped the night before, and handed on unread. */
const zipped = (file: Response) =>
  new Response(file.body, { ...AS_IT_IS, headers: { "content-type": "application/json", "content-encoding": "gzip", "cache-control": FOR_GOOD } });

const notHere = (c: Context) => c.json({ error: "Not found" }, 404, { "cache-control": "no-store" });

/** `undefined` for an address that can't be read. */
function decoded(path: string): string | undefined {
  try {
    return decodeURIComponent(path);
  } catch {
    return undefined;
  }
}

export function fileRoutes({ ASSETS, NIGHT, ADDRESS, DB }: Pick<Env, "ASSETS" | "NIGHT" | "ADDRESS" | "DB">, { byTicket, isIn }: ReturnType<typeof whoAsks>, limits: Limits) {
  const page = (path: string) => ASSETS.fetch(new URL(path, ADDRESS).href), ready = (path: string) => NIGHT.fetch(new URL(path, ADDRESS).href);
  const routes = new Hono<Asking>(), expected = makeExpected({ DB });

  // One call for a visitor who isn't signed in, and none for the files of that page.
  routes.get("/", async (c) => {
    const file = await page(await isIn(c) ? "/index.html" : "/sign-in.html");
    return file.ok ? new Response(file.body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache" } }) : notHere(c);
  });

  routes.get("/n/current", byTicket, async (c) => {
    const [name, when] = await Promise.all([ready("/n/current"), expected()]);
    return name.ok ? c.text((await name.text()).trim(), 200, { "cache-control": "no-store", ...(when && { [EXPECTED]: when }) }) : notHere(c);
  });

  // Loading ahead: one call, and each stock counted.
  routes.get("/n/:night/stocks/:list", byTicket, async (c) => {
    const { night, list } = c.req.param(), symbols = readSeveral(list);
    if (!NAME.test(night)) return notHere(c);
    if (!symbols) return c.json({ error: `Choose up to ${MOST_AT_ONCE} stocks` }, 400, { "cache-control": "no-store" });
    await limits.stocks(c.get("person"), symbols);
    const files = await Promise.all(symbols.map(async (symbol) => {
      const file = await ready(`/n/${night}/stock/${encodeURIComponent(symbol)}`);
      if (file.ok) return { symbol, file: new Uint8Array(await file.arrayBuffer()) };
      await file.body?.cancel();
      // Only a stock without a file has none: a fault of the store mustn't be kept for good.
      if (file.status !== 404) throw new Error(`The store answered ${file.status}`);
      return { symbol, file: null };
    }));
    // A night that's gone has none of them, and mustn't be kept as if its stocks had no file.
    if (files.every(({ file }) => !file)) return notHere(c);
    return new Response(joinFiles(files), { headers: { "content-type": "application/octet-stream", "cache-control": FOR_GOOD } });
  });

  routes.get("/n/:night/*", byTicket, async (c) => {
    const [, , night, ...rest] = new URL(c.req.url).pathname.split("/"), path = decoded(rest.join("/"));
    if (!NAME.test(night!) || !path || !GIVEN.test(path)) return notHere(c);
    // Counted before anything is opened.
    if (path.startsWith("stock/")) await limits.stocks(c.get("person"), [path.slice("stock/".length)]);
    const file = await ready(`/n/${night}/${path.split("/").map(encodeURIComponent).join("/")}`);
    return file.ok ? zipped(file) : notHere(c);
  });
  return routes;
}
