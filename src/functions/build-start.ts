// What the host starts by the clock after a session: the daily build at GitHub, whose own timers come late or not
// at all, and are switched off after 60 days in which nobody works on the repository.
import { closesAt, isSession, lastClosedSession, newYork, OPENS } from "../shared/calendar.ts";
import { isDue, SETTLED } from "../shared/night-due.ts";
import type { Env } from "./app.ts";
import { expectedOf, keepExpected, type Job } from "./evening.ts";

/**
 * Each hour from the earliest time a day can be final, which is 18:00 UTC in summer on a half day, and again until the
 * morning, as Yahoo may lack a day for hours in between; each time with two more tries. They only do something as long
 * as the night is due.
 */
export const BUILD_START = "17,37,57 0,3,6,9,12,18-23 * * *";

/** This one workflow, on main, and nothing else: the key could start the others too. */
const ACTIONS = "https://api.github.com/repos/SayemW/stock-desk/actions", WORKFLOW = `${ACTIONS}/workflows/daily.yml`;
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

interface Run { id?: number; status: string; conclusion: string | null; created_at: string }
export type Ask = (address: string, init: RequestInit) => Promise<Response>;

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

/** Keeps when the data of the run under way can be expected. What can't be had is left as it was, and its time passes. */
async function noteExpected(env: Env, run: Run | undefined, call: (path: string) => Promise<Response>, now: number): Promise<string | null> {
  if (!run || !Number.isInteger(run.id)) return null;
  try {
    const answer = await call(`/runs/${run.id}/jobs?per_page=20`);
    if (answer.ok) await keepExpected(env, lastClosedSession(now, SETTLED), expectedOf((await answer.json() as { jobs: Job[] }).jobs, now));
    return null;
  } catch (error) {
    return `When the evening's data can be expected: ${(error as Error).name}`;
  }
}

/**
 * Starts the build where a night is due and no build is under way. What it returns goes into the
 * log: always words of ours, as GitHub's could hold anything. It never throws.
 */
export async function startBuild(env: Env, now = Date.now(), ask: Ask = fetch): Promise<string | null> {
  if (isUnderWay(now) || !isDue(await nightOnline(env), now)) return null;
  if (!env.GITHUB_START) return "The build's start: GITHUB_START isn't set";
  const headers = { authorization: `Bearer ${env.GITHUB_START}`, accept: "application/vnd.github+json", "user-agent": "stock-desk", "x-github-api-version": "2022-11-28" };
  // Another address must never get the key.
  const call = (path: string, init: RequestInit = {}, at = WORKFLOW) => ask(at + path, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
  try {
    const had = await call("/runs?branch=main&per_page=5");
    // If that can't be read it is started all the same: one too many ends in seconds.
    const runs = had.ok ? (await had.json() as { workflow_runs: Run[] }).workflow_runs : [];
    if (runs.some((run) => isEnough(run, now))) return await noteExpected(env, runs.find((run) => run.status === "in_progress"), (path) => call(path, {}, ACTIONS), now);
    return `The build's start: ${(await call("/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) })).status}`;
  } catch (error) {
    return `The build's start: ${(error as Error).name}`;
  }
}
