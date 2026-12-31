// What the host starts by the clock after a session: the first round and the daily build at GitHub, whose own timers come
// late or not at all, and are switched off after 60 days in which nobody works on the repository.
import { closedAt, closesAt, isSession, lastClosedSession, newYork, OPENS } from "../shared/calendar.ts";
import { isDue, isFirstDue, isFirstStart, SETTLED } from "../shared/night-due.ts";
import type { Env } from "./app.ts";

/**
 * Each hour from the earliest time a day can be final, which is 18:00 UTC in summer on a half day, and again until the
 * morning, as Yahoo may lack a day for hours in between; each time with two more tries. They only do something as long
 * as the night is due.
 */
export const BUILD_START = "17,37,57 0,3,6,9,12,18-23 * * *";

/** These two workflows, on main, and nothing else: the key could start the others too. */
const WORKFLOWS = "https://api.github.com/repos/SayemW/stock-desk/actions/workflows/";
const HOUR = 3_600_000;
/** One start an hour, also after a build that failed at once: GitHub may send a mail for each. */
const REST = 55 * 60_000;
/** One that ended well without a night only found that Yahoo lacks the day, in a minute, so the next try may follow. */
const SHORT_REST = 15 * 60_000;
/** A build and its night take six hours at most. What is older and still open hangs, and holds up nothing. */
const LONGEST = 9 * HOUR;

/** From the opening until the day is final. A build of the day before would hold up this day's, and see prices that still move. */
function isUnderWay(now: number): boolean {
  const { day, minutes } = newYork(now);
  return isSession(day) && minutes >= OPENS && minutes < closesAt(day) + SETTLED;
}

interface Run { status: string; conclusion: string | null; created_at: string; display_title?: string }
export type Ask = (address: string, init: RequestInit) => Promise<Response>;

export const headersFor = (key: string) => ({ authorization: `Bearer ${key}`, accept: "application/vnd.github+json", "user-agent": "stock-desk", "x-github-api-version": "2022-11-28" });

/** What the night that is online is called; null where that can't be told. */
async function nightOnline({ NIGHT, ADDRESS }: Env): Promise<string | null> {
  try {
    const file = await NIGHT.fetch(new URL("/n/current", ADDRESS).href);
    return file.ok ? (await file.text()).trim() : null;
  } catch {
    return null;
  }
}

function isEnough({ status, conclusion, created_at: made }: Run, now: number): boolean {
  const lasts = status !== "completed" ? LONGEST : conclusion === "success" ? SHORT_REST : REST;
  return now - Date.parse(made) < lasts;
}

/** `what` is what the log calls it. */
interface Start { file: "daily.yml" | "first.yml"; what: string; inputs?: Record<string, string> }

/** Starts a workflow unless `isEnoughOf` says of its latest runs that there's no need. What it returns goes into the log: always words of ours, as GitHub's could hold anything. It never throws. */
async function startAt({ file, what, inputs }: Start, key: string | undefined, isEnoughOf: (runs: readonly Run[]) => boolean, ask: Ask): Promise<string | null> {
  if (!key) return `${what}: GITHUB_START isn't set`;
  const headers = headersFor(key);
  // Another address must never get the key.
  const call = (path: string, init: RequestInit = {}) => ask(WORKFLOWS + file + path, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
  try {
    const had = await call("/runs?branch=main&per_page=5");
    // If that can't be read it is started all the same: one too many ends in seconds.
    if (isEnoughOf(had.ok ? (await had.json() as { workflow_runs: Run[] }).workflow_runs : [])) return null;
    return `${what}: ${(await call("/dispatches", { method: "POST", body: JSON.stringify({ ref: "main", ...(inputs && { inputs }) }) })).status}`;
  } catch (error) {
    return `${what}: ${(error as Error).name}`;
  }
}

/** Starts the build where a night is due and no build is under way. */
export async function startBuild(env: Env, now = Date.now(), ask: Ask = fetch): Promise<string | null> {
  if (isUnderWay(now) || !isDue(await nightOnline(env), now)) return null;
  return startAt({ file: "daily.yml", what: "The build's start" }, env.GITHUB_START, (runs) => runs.some((run) => isEnough(run, now)), ask);
}

/** What the workflow calls its runs (`run-name` in first.yml). One that only measures stands in nobody's way. */
const SENT = "First round, send", MEASURED = "First round, measure";

/**
 * Starts the first round some minutes after the bell. It's asked each minute, and looks further only in a few of them. One that
 * ended without a night, as where Yahoo lacked the day, may be followed by another; one that comes twice waits for the first and then finds nothing to do.
 * Beside it one that only measures, once a session: how many closes and ratings the evening's exact prices change.
 */
export async function startFirst(env: Env, now = Date.now(), ask: Ask = fetch): Promise<string | null> {
  if (!isFirstStart(now) || !isFirstDue(await nightOnline(env), now, "begin")) return null;
  const bell = closedAt(lastClosedSession(now)), isOfToday = (run: Run, title: string) => run.display_title === title && Date.parse(run.created_at) >= bell;
  const first = await startAt({ file: "first.yml", what: "The first round's start" }, env.GITHUB_START, (runs) => runs.some((run) => isOfToday(run, SENT) && run.status !== "completed"), ask);
  // After it, so that nothing about the measuring can keep the round from starting.
  const measured = env.GITHUB_START ? await startAt({ file: "first.yml", what: "Its measuring", inputs: { what: "measure" } }, env.GITHUB_START, (runs) => runs.some((run) => isOfToday(run, MEASURED)), ask) : null;
  return [first, measured].filter(Boolean).join("; ") || null;
}
