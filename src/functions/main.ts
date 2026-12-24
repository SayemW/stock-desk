// Where the host comes in: with a request, or by the clock. It may export only that: the host refuses
// to start with anything else.
import { makeApp, type Env } from "./app.ts";
import { BUILD_START, startBuild } from "./build-start.ts";
import { DAILY, makeTimed, untilSettled } from "./timed.ts";

let made: ReturnType<typeof makeApp> | undefined;
const timed = makeTimed();

export default {
  fetch: (request: Request, env: Env) => (made ??= makeApp(env)).app.fetch(request, env),
  async scheduled({ cron }: { cron: string }, env: Env) {
    if (cron === DAILY) return timed.daily(env);
    if (cron === BUILD_START) {
      const said = await startBuild(env);
      if (said) console.log(said);
      return;
    }
    await new Promise((done) => setTimeout(done, untilSettled(Date.now())));
    const done = await timed.minute(env);
    if (done && (done.stocks || done.sent)) console.log("Alerts:", JSON.stringify(done));
  },
};
