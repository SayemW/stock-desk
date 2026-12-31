// POST /report, the one door that's open without signing in, for the website and the Mac and Windows apps: takes a
// bug report and has GitHub open an issue with it. It reads nothing, and answers only "sent" or why not.
import { createHmac } from "node:crypto";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Env } from "./app.ts";
import { headersFor, type Ask } from "./build-start.ts";
import type { Database, Row, Statement } from "./d1.ts";
import { dayOf } from "./limits.ts";
import { easternHour } from "../shared/eastern.ts";
import { areDetails, faultOf, issueOf, MOST_BYTES, type Report } from "../shared/report.ts";

/** Reports a day from one network address, and from everybody. */
export const MOST_ONE = 5;
export const MOST_ALL = 40;
/** After so long, in ms, one that never ended may be sent again. */
const HANGS = 60_000;

/** This one workflow, on main. It needs nothing but the text. */
const START = "https://api.github.com/repos/SayemW/stock-desk/actions/workflows/report.yml/dispatches";

const ELSEWHERE = "You can still open it on GitHub.";
type Answer = { status: 200 } | { status: 400 | 403 | 409 | 413 | 429 | 502 | 503; error: string };
const answer = (c: Context, it: Answer) => c.json(it.status === 200 ? { sent: true } : { error: it.error }, it.status, { "cache-control": "no-store" });

/** The network somebody comes from: of the newer addresses each home has a whole range, told by the first half. */
export function networkOf(address: string): string {
  if (!address.includes(":")) return address;
  const [head = [], tail = []] = address.split("::").map((part) => part.split(":").filter(Boolean));
  return [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail].slice(0, 4).join(":");
}

function readReport(sent: unknown): Report | null {
  const { observed, expected, details } = (sent ?? {}) as Partial<Record<keyof Report, unknown>>;
  return typeof observed === "string" && typeof expected === "string" && typeof details === "string" && areDetails(details) ? { observed, expected, details } : null;
}

/** Puts a report in, where there's room for it. What the refused ones cost is reading alone. */
async function putIn(db: Database, { day, id, sender, now }: { day: string; id: string; sender: string; now: number }): Promise<Answer | "go"> {
  const [put, , [found]] = (await db.batch<Row>([
    db.prepare(`INSERT INTO reports (day, id, at) SELECT ?1, ?2, ?3
      WHERE (SELECT count(*) FROM reports WHERE day = ?1) < ?5 AND NOT EXISTS (SELECT 1 FROM report_senders WHERE day = ?1 AND sender = ?4 AND n >= ?6)
      ON CONFLICT DO UPDATE SET at = excluded.at WHERE sent = 0 AND at < excluded.at - ?7 RETURNING id`).bind(day, id, now, sender, MOST_ALL, MOST_ONE, HANGS),
    db.prepare(`INSERT INTO report_senders (day, sender, n) SELECT ?1, ?4, 1 WHERE EXISTS (SELECT 1 FROM reports WHERE day = ?1 AND id = ?2 AND at = ?3 AND sent = 0)
      ON CONFLICT DO UPDATE SET n = n + 1`).bind(day, id, now, sender),
    db.prepare(`SELECT (SELECT sent FROM reports WHERE day = ?1 AND id = ?2) sent, (SELECT n FROM report_senders WHERE day = ?1 AND sender = ?3) n`).bind(day, id, sender),
  ])).map(({ results }) => results) as [Row[], Row[], Row[]];
  if (put.length) return "go";
  if (Number(found?.sent) === 1) return { status: 200 };
  if (found?.sent === 0) return { status: 409, error: "It's being sent already. Please look again in a minute." };
  // The host's days begin at midnight UTC.
  const on = easternHour(Date.parse(day) + 86_400_000), who = Number(found?.n) >= MOST_ONE ? "from your network" : "from everybody together";
  return { status: 429, error: `That's all the reports we take in a day ${who}. It goes on at ${on}. ${ELSEWHERE}` };
}

/** Whether GitHub took it. The log gets a number or the name of a fault, never what GitHub says or somebody wrote. */
async function send(key: string, inputs: { id: string; title: string; body: string }, ask: Ask): Promise<boolean> {
  try {
    const { status } = await ask(START, { method: "POST", headers: headersFor(key), redirect: "manual", signal: AbortSignal.timeout(15_000), body: JSON.stringify({ ref: "main", inputs }) });
    if (status !== 200 && status !== 204) console.error("A report:", status);
    return status === 200 || status === 204;
  } catch (error) {
    console.error("A report:", (error as Error).name);
    return false;
  }
}

/** Counted, sent on, and taken out again where GitHub didn't take it, so that it can be tried again. */
async function pass(env: Env, report: Report, sender: string, { now, ask }: Clock): Promise<Answer> {
  const issue = await issueOf(report), day = dayOf(now), { DB, GITHUB_START = "" } = env, { id } = issue;
  const room = await putIn(DB, { day, id, sender, now });
  if (room !== "go") return room;
  if (await send(GITHUB_START, issue, ask)) {
    await DB.prepare("UPDATE reports SET sent = 1 WHERE day = ? AND id = ?").bind(day, id).run();
    return { status: 200 };
  }
  await DB.batch([
    DB.prepare("DELETE FROM reports WHERE day = ? AND id = ?").bind(day, id),
    DB.prepare("UPDATE report_senders SET n = n - 1 WHERE day = ? AND sender = ?").bind(day, sender),
  ]);
  return { status: 502, error: `GitHub didn't take it. Please try again in a minute. ${ELSEWHERE}` };
}

interface Clock { now: number; ask: Ask }

/** To stand before the check for our own page, which an app isn't. `secret` keeps the kept addresses from being guessed. */
export function reportRoute(env: Env, { address, secret }: { address: string; secret: string }, ask: Ask = (...given) => fetch(...given)) {
  const app = new Hono(), own = new URL(address).hostname;
  // What costs least comes first: nothing up to the last line asks the database.
  app.post("/", async (c, next) => {
    // Another website's page always says where it's from; an app says nothing.
    const origin = c.req.header("origin");
    if (origin !== undefined && origin !== address) return answer(c, { status: 403, error: "That came from another site." });
    if (env.REPORTS === "off" || !env.GITHUB_START) return answer(c, { status: 503, error: `No reports are taken here just now. ${ELSEWHERE}` });
    const network = networkOf(c.req.header("cf-connecting-ip") ?? "unknown");
    if (env.REPORTERS && !(await env.REPORTERS.limit({ key: network })).success) return answer(c, { status: 429, error: "Too many at once. Please wait a minute." });
    await next();
  }, bodyLimit({ maxSize: MOST_BYTES, onError: (c) => answer(c, { status: 413, error: "That's too long." }) }), async (c) => {
    const report = readReport(await c.req.json<unknown>().catch(() => null)), fault = report ? faultOf(report, own) : "That isn't a report.";
    if (!report || fault) return answer(c, { status: 400, error: fault! });
    const now = Date.now(), network = networkOf(c.req.header("cf-connecting-ip") ?? "unknown");
    // Another one each day, so that two days can't be joined.
    const sender = createHmac("sha256", secret).update(`report ${dayOf(now)} ${network}`).digest("base64url").slice(0, 22);
    return answer(c, await pass(env, report, sender, { now, ask }));
  });
  app.onError((error, c) => {
    console.error("A report:", error.name);
    return answer(c, { status: 502, error: `That didn't work. Please try again in a minute. ${ELSEWHERE}` });
  });
  return app;
}

/** Removes what was kept of the days before. */
export const pastReports = (db: Database, now: number): Statement[] =>
  ["reports", "report_senders"].map((table) => db.prepare(`DELETE FROM ${table} WHERE day < ?`).bind(dayOf(now)));
