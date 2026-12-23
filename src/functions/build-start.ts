// What the host starts by the clock after a session: the daily build at GitHub, whose own timers come late or not
// at all, and are switched off after 60 days in which nobody works on the repository.
import { lastClosedSession } from "../shared/calendar.ts";
import type { Env } from "./app.ts";

/**
 * After the close in New York, summer and winter, and again later in the night, each time with two more tries.
 * They only do something as long as the day isn't online.
 */
export const BUILD_START = "17,37,57 0,3,6,9,22 * * *";

/** This one workflow, on main, and nothing else: the key could start the others too. */
const WORKFLOW = "https://api.github.com/repos/SayemW/stock-desk/actions/workflows/daily.yml";
/** Minutes after the close from which on a day is built, as in scripts/daily.ts. */
const SETTLED = 60;
const HOUR = 3_600_000;
/** One start an hour, also after a build that failed at once. */
const REST = 55 * 60_000;
/** A build and its night take six hours at most. What is older and still open hangs, and holds up nothing. */
const LONGEST = 9 * HOUR;

interface Run { status: string; created_at: string }
export type Ask = (address: string, init: RequestInit) => Promise<Response>;

/** The day of the night that is online; null where that can't be told. */
async function dayOnline({ NIGHT, ADDRESS }: Env): Promise<string | null> {
  try {
    const file = await NIGHT.fetch(new URL("/n/current", ADDRESS).href);
    return file.ok ? /^\d{4}-\d\d-\d\d(?=-)/.exec(await file.text())?.[0] ?? null : null;
  } catch {
    return null;
  }
}

const isEnough = ({ status, created_at: made }: Run, now: number) => now - Date.parse(made) < (status === "completed" ? REST : LONGEST);

/**
 * Starts the build where the last session's day isn't online and none is under way. What it returns goes into the
 * log: always words of ours, as GitHub's could hold anything. It never throws.
 */
export async function startBuild(env: Env, now = Date.now(), ask: Ask = fetch): Promise<string | null> {
  const day = await dayOnline(env);
  if (day !== null && day >= lastClosedSession(now, SETTLED)) return null;
  if (!env.GITHUB_START) return "The build's start: GITHUB_START isn't set";
  const headers = { authorization: `Bearer ${env.GITHUB_START}`, accept: "application/vnd.github+json", "user-agent": "stock-desk", "x-github-api-version": "2022-11-28" };
  // Another address must never get the key.
  const call = (path: string, init: RequestInit = {}) => ask(WORKFLOW + path, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
  try {
    const had = await call("/runs?branch=main&per_page=5");
    // If that can't be read it is started all the same: one too many ends in seconds.
    const runs = had.ok ? (await had.json() as { workflow_runs: Run[] }).workflow_runs : [];
    if (runs.some((run) => isEnough(run, now))) return null;
    return `The build's start: ${(await call("/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) })).status}`;
  } catch (error) {
    return `The build's start: ${(error as Error).name}`;
  }
}
