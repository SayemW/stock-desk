// Signing in with Google: the routes under /auth/. The sign-in itself is openid-client's.
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Google, Message, UnderWay } from "../server/google.ts";
import type { Sessions } from "./sessions.ts";
import { COOKIE, dropCookies, keepSession, sessionToken, type Asking, type whoAsks } from "./who.ts";

const UNDER_WAY = "signing-in";
/** How long one may take at Google's page, in seconds. */
const PATIENCE = 600;

/** A place in this app to go on at; its first page for anything that leads elsewhere. */
export function placeWithin(address: string, to: string | undefined): string {
  const url = to?.startsWith("/") ? URL.parse(to, address) : null;
  return url?.origin === address && !url.pathname.startsWith("//") ? url.pathname + url.search : "/";
}

/** A sign-in under way, kept in the browser that began it, and the place to go on at. */
type Begun = UnderWay & { to: string };

function readBegun(text: string): Begun | null {
  try {
    const found = JSON.parse(decodeURIComponent(text)) as Partial<Begun> | null;
    const parts = [found?.state, found?.nonce, found?.verifier, found?.to];
    return parts.every((p) => typeof p === "string" && p) ? (found as Begun) : null;
  } catch {
    return null;
  }
}

interface Needs {
  address: string;
  google: Google;
  sessions: Sessions;
  checks: Pick<ReturnType<typeof whoAsks>, "byAddress" | "byLeaving">;
}

export function signInRoutes({ address, google, sessions, checks: { byAddress, byLeaving } }: Needs) {
  const app = new Hono<Asking>();
  app.use(async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });
  /** Back to the page, which has a sentence for each reason. */
  const failed = (c: Context, why: Message) => c.redirect(`/?sign-in=${why}`, 303);

  app.get("/start", byAddress, async (c) => {
    try {
      const { at, way } = await google.begin();
      const begun: Begun = { ...way, to: placeWithin(address, c.req.query("to")) };
      setCookie(c, UNDER_WAY, encodeURIComponent(JSON.stringify(begun)), { ...COOKIE, maxAge: PATIENCE });
      return c.redirect(at, 303);
    } catch (error) {
      note(error);
      return failed(c, "failed");
    }
  });

  app.get("/back", byAddress, async (c) => {
    const begun = readBegun(getCookie(c, UNDER_WAY, "host") ?? "");
    // Used once, whatever comes of it.
    deleteCookie(c, UNDER_WAY, COOKIE);
    try {
      const came = begun ? await google.whoCame(new URL(c.req.url), begun) : "failed";
      if (!begun || typeof came === "string") return failed(c, typeof came === "string" ? came : "failed");
      const token = await sessions.begin(came, sessionToken(c));
      // A ticket left here may be another person's.
      dropCookies(c);
      keepSession(c, token);
      return c.redirect(placeWithin(address, begun.to), 303);
    } catch (error) {
      note(error);
      return failed(c, "failed");
    }
  });

  app.get("/me", byAddress, async (c) => {
    const person = await sessions.find(sessionToken(c));
    return c.json({ signIn: true, id: person?.id ?? null, name: person?.name ?? null, ...(person?.isOwner && { isOwner: true }) });
  });

  app.post("/out", byLeaving, async (c) => {
    await sessions.end(sessionToken(c));
    dropCookies(c);
    return c.body(null, 204);
  });

  app.post("/forget", byLeaving, async (c) => {
    await sessions.forget(c.get("person"));
    dropCookies(c);
    return c.body(null, 204);
  });
  return app;
}

/** The kind of fault only: its text may hold what Google sent back. */
function note(error: unknown) {
  console.error("Signing in:", error instanceof Error ? `${error.name} ${String((error as { code?: unknown }).code ?? "")}` : "failed");
}
