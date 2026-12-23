// Reading and changing what a person keeps: /api/own, /api/own/KIND/ITEM, and the lists under /api/watch.
// The same addresses and answers as at home.
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { alertChecks, uncheckedSince } from "./alert-store.ts";
import type { Database } from "./d1.ts";
import type { Limits } from "./limits.ts";
import { changeLists, readLists, STARTER, type Change } from "./lists.ts";
import { changes, drop, keep, LIMITS, take, type Given } from "./own.ts";
import { change } from "./own-many.ts";
import { Refused } from "./refused.ts";
import { SYMBOL, symbolsIn } from "../shared/symbols.ts";
import { sessionToken, type Asking, type whoAsks } from "./who.ts";

/** Bytes of an answer: a character takes up to three, and a little more in JSON. */
const most = (characters: number) => bodyLimit({ maxSize: 4 * characters, onError: () => { throw new Refused(413, "Too much at once"); } });

const readBody = (c: Context) => c.req.json<unknown>().catch(() => { throw new Refused(400, "Not JSON"); });

async function readItems(c: Context): Promise<Given[]> {
  const items = (await readBody(c) as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.some((i) => typeof i !== "object" || i === null)) throw new Refused(400, "Send the items");
  return items as Given[];
}

function readSince(text = "0"): number {
  const since = Number(text);
  if (!Number.isSafeInteger(since) || since < 0) throw new Refused(400, "`since` is a number from an earlier answer");
  return since;
}

/** What a request to /api/watch asks for: `symbol` is about stocks in a list, `name` about the list. */
function changeOf(method: string, id: number, { symbol, name, first, copy }: Record<string, string | undefined>): Change {
  if (symbol !== undefined) {
    const symbols = symbolsIn(symbol), included = method === "PUT";
    // Whether there is such a stock is for the page to know, which has them all.
    if (!id || !symbols.length || !symbols.every((s) => SYMBOL.test(s))) throw new Refused(400, "Choose a list and symbol");
    return { id, symbols, included, first: included && first !== undefined };
  }
  if (method === "DELETE") return { id, remove: true };
  return id ? { id, rename: name ?? "" } : { make: name ?? "", copy: copy === undefined ? undefined : Number(copy) };
}

export function ownRoutes(db: Database, bySession: ReturnType<typeof whoAsks>["bySession"], limits: Pick<Limits, "things">) {
  const app = new Hono<Asking>();
  app.use(async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });
  app.onError((error, c) => {
    if (error instanceof Refused) return c.json({ error: error.message }, error.status as 400);
    // The check before a route has its answer ready.
    if (error instanceof HTTPException) return error.getResponse();
    console.error("Own things:", error.name);
    return c.json({ error: "That didn't work. Please try again." }, 500);
  });

  app.get("/own", bySession, async (c) => {
    const person = c.get("person"), since = readSince(c.req.query("since"));
    const [answer, { checked }] = await Promise.all([changes(db, person, since), alertChecks(db)]);
    // The host checks the alerts, so the page doesn't, and says when they weren't.
    return c.json({ ...answer, unchecked: uncheckedSince(checked) });
  });
  app.post("/own", bySession, most(LIMITS.all), async (c) => {
    const person = c.get("person"), items = await readItems(c);
    await limits.things(person, items.length);
    const { left } = await take(db, person, items);
    return c.json({ ...(await changes(db, person)), left });
  });
  app.put("/own", bySession, most(LIMITS.all), async (c) => {
    const person = c.get("person"), items = await readItems(c);
    await limits.things(person, items.length);
    return c.json(await change(db, person, items));
  });
  app.put("/own/:kind/:item", bySession, most(LIMITS.value), async (c) => {
    const person = c.get("person"), given = { ...c.req.param(), value: await readBody(c) };
    return c.json(await keep(db, person, given));
  });
  app.delete("/own/:kind/:item", bySession, async (c) => {
    const person = c.get("person"), { kind, item } = c.req.param();
    return c.json(await drop(db, person, kind, item));
  });

  // Without a session it's a visitor, who sees the list that everybody begins with.
  app.get("/watch", async (c, next) => (sessionToken(c) ? next() : c.json([{ id: 0, ...STARTER }])), bySession, async (c) => {
    const person = c.get("person");
    const lists = await readLists(db, person);
    return c.json(lists.map(({ id, name, symbols }) => ({ id, name, symbols })));
  });
  app.on(["PUT", "DELETE"], ["/watch", "/watch/:id{[0-9]+}"], bySession, async (c) => {
    const person = c.get("person"), change = changeOf(c.req.method, Number(c.req.param("id") ?? 0), c.req.query());
    return c.json(await changeLists(db, person, change));
  });
  return app;
}
