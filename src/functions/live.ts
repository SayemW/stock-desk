// Prices as they move, asked of Yahoo while somebody looks, with the same answer as at home. Here one person's
// call can't wait for a request that another's has begun, so only answers that are there are shared: in the
// memory of this function, and in the host's own store.
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import type { Limits } from "./limits.ts";
import type { Asking, whoAsks } from "./who.ts";
import { askYahoo, type Ask } from "./yahoo.ts";
import { HttpError, retryAfter } from "../shared/http-error.ts";
import { liveBudget, makeLive, nothingKept, readRequest } from "../shared/live-prices.ts";
import { patient, rested } from "../shared/patient.ts";

/** Seconds in the host's store, by address: the open stock's bar, prices of rows, and those before and after hours. */
const keptFor = (url: string) => (!url.includes("interval=1d") ? 50 : url.includes("/spark?") ? 15 : 4);

const refuse = (status: 400 | 413, error: string): never => {
  throw new HTTPException(status, { res: Response.json({ error }, { status, headers: { "cache-control": "no-store" } }) });
};

export function liveRoutes({ byTicketCounting }: Pick<ReturnType<typeof whoAsks>, "byTicketCounting">, limits: Limits, ask: Ask = askYahoo, clock = Date.now) {
  const kept = nothingKept(), budget = liveBudget(clock), rest = rested();
  let slower = 1;
  const get = async (url: string) => {
    const answer = await ask(url, keptFor(url));
    if (answer.ok) return answer;
    await answer.body?.cancel();
    throw new HttpError(answer.status, `Yahoo answered ${answer.status}`, retryAfter(answer.headers, clock()));
  };
  const routes = new Hono<Asking>();
  routes.post("/live", byTicketCounting(async (id) => { slower = await limits.live(id); }), bodyLimit({ maxSize: 4096, onError: () => refuse(413, "Too much at once") }), async (c) => {
    let wanted: ReturnType<typeof readRequest>;
    try {
      wanted = readRequest(await c.req.json().catch(() => null));
    } catch (err) {
      return refuse(400, err instanceof HttpError ? err.message : "Not a question about prices");
    }
    // Made anew for each call, so that nothing under way is shared.
    const answer = await makeLive(patient(get, clock, rest), clock, kept, budget)(wanted);
    return c.json({ ...answer, ...(slower > 1 && { slower }) }, 200, { "cache-control": "no-store" });
  });
  return routes;
}
