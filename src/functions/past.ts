// A past day's table, out of the host's database: the night's files are sent anew each night, and these never change.
import { Hono } from "hono";
import { rows, type Database } from "./d1.ts";
import { PAST_FORM } from "../shared/ready-past.ts";
import type { Limits } from "./limits.ts";
import type { Asking, whoAsks } from "./who.ts";

export function pastRoutes(db: Database, { byTicket }: Pick<ReturnType<typeof whoAsks>, "byTicket">, limits: Pick<Limits, "past">) {
  const routes = new Hono<Asking>();
  routes.get("/n/past/:day", byTicket, async (c) => {
    const day = c.req.param("day"), notHere = () => c.json({ error: "Not found" }, 404, { "cache-control": "no-store" });
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) return notHere();
    // Counted before anything is read: each has a price of every stock.
    await limits.past(c.get("person"), day);
    const parts = await rows(db, "SELECT parts, text FROM past_days WHERE day = ? ORDER BY part", day);
    if (!parts.length || parts.length !== parts[0]!.parts) return notHere();
    // Handed on as it lies there: unpacking it would take more time than a call has.
    return c.text(parts.map((p) => p.text).join(""), 200, { "x-form": PAST_FORM, "cache-control": "private, max-age=31536000, immutable" });
  });
  return routes;
}
