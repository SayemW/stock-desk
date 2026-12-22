// The page and the ready-made files. A file is open to nobody unless its kind is named here: the set
// also holds what only the check of the alerts may read, the last close of every stock.
import { Hono, type Context } from "hono";
import type { Env } from "./app.ts";
import type { Limits } from "./limits.ts";
import type { Asking, whoAsks } from "./who.ts";

/** The kinds that a person signed in may have, below a night's address. */
const GIVEN = /^(first|table|market|reports|splits|groups|(stock|period|index|weeks|group)\/[\^A-Za-z0-9][\w.$^-]*)$/;
const NIGHT = /^\d{4}-\d\d-\d\d-[\w-]{1,30}$/;
/** What a browser has of a night never changes. */
const FOR_GOOD = "private, max-age=31536000, immutable";

type Asset = (path: string) => Promise<Response>;

/** Without this the host would zip what is zipped already. Node's own `Response` doesn't know it and needs no telling. */
const AS_IT_IS = { encodeBody: "manual" };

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

export function fileRoutes({ ASSETS, ADDRESS }: Pick<Env, "ASSETS" | "ADDRESS">, { byTicket, isIn }: ReturnType<typeof whoAsks>, limits: Limits) {
  const asset: Asset = (path) => ASSETS.fetch(new URL(path, ADDRESS).href);
  const routes = new Hono<Asking>();

  // One call for a visitor who isn't signed in, and none for the files of that page.
  routes.get("/", async (c) => {
    const page = await asset(await isIn(c) ? "/index.html" : "/sign-in.html");
    return page.ok ? new Response(page.body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache" } }) : notHere(c);
  });

  routes.get("/n/current", byTicket, async (c) => {
    const name = await asset("/n/current");
    return name.ok ? c.text((await name.text()).trim(), 200, { "cache-control": "no-store" }) : notHere(c);
  });

  routes.get("/n/:night/*", byTicket, async (c) => {
    const [, , night, ...rest] = new URL(c.req.url).pathname.split("/"), path = decoded(rest.join("/"));
    if (!NIGHT.test(night!) || !path || !GIVEN.test(path)) return notHere(c);
    // Counted before anything is opened.
    if (path.startsWith("stock/")) await limits.stocks(c.get("person"), [path.slice("stock/".length)]);
    const file = await asset(`/n/${night}/${path.split("/").map(encodeURIComponent).join("/")}`);
    return file.ok ? zipped(file) : notHere(c);
  });
  return routes;
}
