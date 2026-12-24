// The functions at the host, all behind one address. Each part has a file of its own; this one puts
// the checks before them, so that nothing is open that isn't named here.
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { makeGoogle } from "../server/google.ts";
import { readOnline, ruleOf } from "../server/online.ts";
import type { Database } from "./d1.ts";
import { fileRoutes } from "./files.ts";
import { forgetDays, makeLimits, type Limiter } from "./limits.ts";
import { liveRoutes } from "./live.ts";
import { starterList } from "./lists.ts";
import { ownRoutes } from "./own-routes.ts";
import { forgetOwn, startOwn } from "./own.ts";
import { numbersRoutes } from "./numbers.ts";
import { forgetOwner, markOwner } from "./owner.ts";
import { forgetPush, pushRoutes } from "./push.ts";
import { pastRoutes } from "./past.ts";
import { reportRoute } from "./report.ts";
import { sessionsIn, type Parts } from "./sessions.ts";
import { signInRoutes } from "./sign-in.ts";
import { makeTickets } from "./ticket.ts";
import { countMade, forgetSeen, makeVisits } from "./visits.ts";
import { fromOwnPage, whoAsks } from "./who.ts";
import { yahooRoutes } from "./yahoo.ts";

/** Files by their address, of which only the path counts. */
export interface Files { fetch(address: string): Promise<Response> }

/** What the host gives the functions: its settings and the databases. */
export interface Env {
  DB: Database;
  /** Past days alone, in a database of their own. */
  PAST: Database;
  /** The page's own files. */
  ASSETS: Files;
  /** The night's ready-made files, in a Worker that only this one reaches. */
  NIGHT: Files;
  /** Calls a minute, by person and by address. */
  LIMITER?: Limiter;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  ADDRESS: string;
  WHO?: string;
  INVITED?: string;
  GOOGLE_STAND_IN?: string;
  /** Starts the daily build at GitHub, and the opening of an issue with a bug report. It can do nothing to code or releases. */
  GITHUB_START?: string;
  /** Bug reports a minute, by network. */
  REPORTERS?: Limiter;
  /** "off" closes the door for bug reports. Set as a secret: an upload deletes a plain variable. */
  REPORTS?: string;
}

/** What each part that keeps something of a person does when an account is made, or deleted. */
const PARTS: Parts = { starting: [(db, person) => startOwn(db, person, [starterList]), countMade], forgetting: [forgetDays, forgetOwn, forgetOwner, forgetPush, forgetSeen] };

/** The settings alone, without what the host has bound. Throws where they are missing or don't add up. */
export function onlineOf({ GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, ADDRESS, WHO, INVITED, GOOGLE_STAND_IN }: Env) {
  const online = readOnline({ GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, ADDRESS, WHO, INVITED, GOOGLE_STAND_IN });
  if (!online) throw new Error("The settings for signing in are missing.");
  return online;
}

/** Without the right settings it throws, and nothing is answered at all. */
export function makeApp(env: Env) {
  const { DB, PAST, LIMITER } = env, online = onlineOf(env);
  const sessions = sessionsIn(DB, ruleOf(online), { ...PARTS, arriving: [markOwner(online)] }), limits = makeLimits(DB, LIMITER);
  const checks = whoAsks(sessions, makeTickets(online.secret), limits, makeVisits(DB));

  const app = new Hono();
  app.use(secureHeaders({ xFrameOptions: "DENY", referrerPolicy: "same-origin", contentSecurityPolicy: {
    defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:", "blob:"], objectSrc: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"], frameAncestors: ["'none'"],
  } }));
  app.route("/report", reportRoute(env, online));
  app.use(fromOwnPage(online.address));
  app.route("/auth", signInRoutes({ address: online.address, google: makeGoogle(online), sessions, checks }));
  app.route("/", numbersRoutes(DB, sessions, checks));
  app.route("/api/push", pushRoutes(DB, checks.bySession, limits, online.address));
  // Before the person's own things, which are never kept: these are, for some minutes.
  app.route("/api", yahooRoutes(checks, limits));
  app.route("/api", liveRoutes(checks, limits));
  app.route("/api", ownRoutes(DB, checks.bySession, limits));
  app.route("/", pastRoutes(PAST, checks, limits));
  app.route("/", fileRoutes(env, checks, limits));
  return { app, limits, ...checks };
}
