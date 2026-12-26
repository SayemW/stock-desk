// Where the host comes in: with a request, or by the clock. It may export only that: the host refuses
// to start with anything else.
import { makeApp, type Env } from "./app.ts";
import { BUILD_START, startBuild, startFirst } from "./build-start.ts";
import { DAILY, makeTimed, untilSettled } from "./timed.ts";

let made: ReturnType<typeof makeApp> | undefined;
const timed = makeTimed();
const say = (said: string | null) => void (said && console.log(said));

export default {
  fetch: (request: Request, env: Env) => (made ??= makeApp(env)).app.fetch(request, env),
  async scheduled({ cron }: { cron: string }, env: Env) {
    if (cron === DAILY) return timed.daily(env);
    if (cron === BUILD_START) return say(await startBuild(env));
    // Beside the alerts, which don't wait for GitHub. Without this line there's no first round, and the evening goes on as without one.
    const first = startFirst(env).then(say);
    await new Promise((done) => setTimeout(done, untilSettled(Date.now())));
    const done = await timed.minute(env);
    if (done && (done.stocks || done.sent)) console.log("Alerts:", JSON.stringify(done));
    await first;
  },
};
