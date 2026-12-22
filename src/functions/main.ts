// Where the host comes in.
import { makeApp, type Env } from "./app.ts";

let made: ReturnType<typeof makeApp> | undefined;

export default {
  fetch: (request: Request, env: Env) => (made ??= makeApp(env)).app.fetch(request, env),
};
