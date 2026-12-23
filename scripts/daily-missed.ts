// After a merge: starts the daily build where the last session's day is missing and no build has been tried since.
//   node scripts/daily-missed.ts
import { execFileSync } from "node:child_process";
import { closedAt, lastClosedSession } from "../src/shared/calendar.ts";
import { releaseTag } from "../src/shared/manifest.ts";
import type { Release } from "./daily-releases.ts";

/** Minutes after the close from which on a day is built, as in daily.ts. */
const SETTLED = 60;

export interface Run { status: string; conclusion: string; createdAt: string }

/**
 * Whether to start a build, and why. One that is under way or waits is enough. After one that failed, each merge
 * would start another long one: only the timers and a start by hand try again.
 */
export function look(releases: readonly Release[], runs: readonly Run[], now: number): { start: boolean; why: string } {
  const session = lastClosedSession(now, SETTLED), tag = releaseTag(session), from = closedAt(session) + SETTLED * 60_000;
  if (releases.some((r) => r.tagName === tag && !r.isDraft)) return { start: false, why: `${tag} is published.` };
  const since = runs.filter((r) => Date.parse(r.createdAt) >= from);
  if (since.some((r) => r.status !== "completed")) return { start: false, why: `${tag} is missing, and a build is under way.` };
  if (since.some((r) => r.conclusion !== "cancelled")) return { start: false, why: `${tag} is missing, and a build for it didn't bring it. The timers try again, or a start by hand.` };
  return { start: true, why: `${tag} is missing, and no build has been tried: starting one.` };
}

if (import.meta.main) {
  const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  const releases = JSON.parse(gh("release", "list", "--limit", "100", "--json", "tagName,isDraft")) as Release[];
  const runs = JSON.parse(gh("run", "list", "--workflow", "daily.yml", "--limit", "50", "--json", "status,conclusion,createdAt")) as Run[];
  const { start, why } = look(releases, runs, Date.now());
  console.log(why);
  if (start) gh("workflow", "run", "daily.yml", "--ref", "main");
}
