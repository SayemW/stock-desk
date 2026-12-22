// Where the host comes in: with a request, or by the clock.
import { makeApp, type Env } from "./app.ts";
import { makeTimed } from "./timed.ts";

let made: ReturnType<typeof makeApp> | undefined;
const timed = makeTimed();

/** The clock's settings at the host, in UTC. Trading hours in New York, summer and winter, with an hour after for a last look. */
export const EVERY_MINUTE = "* 13-22 * * MON-FRI";
export const DAILY = "7 0 * * *";

export default {
  fetch: (request: Request, env: Env) => (made ??= makeApp(env)).app.fetch(request, env),
  async scheduled({ cron }: { cron: string }, env: Env) {
    if (cron === DAILY) return timed.daily(env);
    const done = await timed.minute(env);
    if (done && (done.stocks || done.sent)) console.log("Alerts:", JSON.stringify(done));
  },
};
