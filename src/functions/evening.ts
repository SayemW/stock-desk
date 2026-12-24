// When the data of an evening under way can be expected, by how far its run at GitHub is. The clock keeps it, and it goes along
// with the answer about which night is online, so that no visitor asks for it apart.
import type { Env } from "./app.ts";

/** A job of the daily build, as GitHub tells of it. */
export interface Job { name: string; status: string; conclusion: string | null; started_at: string | null; completed_at: string | null }
/** In milliseconds; null where nobody can know, or where it's there already. */
export interface Expected { ratings: number | null; figures: number | null }

const MINUTE = 60_000;
/** What each part usually takes, in minutes: the early night, the build, and the night after it from the kept history or without. */
const TAKES = { early: 35, build: 100, short: 15, long: 75 };
/** An early night that had nothing to do ends sooner than that, and none came of it. */
const LEAST = 5;

const minutesOf = ({ started_at: from, completed_at: to }: Job) => (from && to ? (Date.parse(to) - Date.parse(from)) / MINUTE : 0);
const cameOf = (early: Job | undefined) => early?.conclusion === "success" && minutesOf(early) >= LEAST;

/** The whole night's end. Null where the build failed, as nobody knows then when the next one goes through. */
function wholeOf(build: Job | undefined, night: Job | undefined, takes: number): number | null {
  if (night?.status === "in_progress" && night.started_at) return Date.parse(night.started_at) + takes * MINUTE;
  if (!build?.started_at || night?.status === "completed") return null;
  if (build.status !== "completed") return Date.parse(build.started_at) + (TAKES.build + takes) * MINUTE;
  return build.conclusion === "success" && build.completed_at ? Date.parse(build.completed_at) + takes * MINUTE : null;
}

/** A time that has passed is no longer one to go by. */
export function expectedOf(jobs: readonly Job[], now: number): Expected {
  const named = (name: string) => jobs.find((job) => job.name === name), early = named("early"), isUnderWay = early?.status === "in_progress" && !!early.started_at;
  const whole = wholeOf(named("build"), named("night"), cameOf(early) || isUnderWay ? TAKES.short : TAKES.long), ahead = (at: number | null) => (at !== null && at > now ? at : null);
  const ratings = isUnderWay ? Date.parse(early!.started_at!) + TAKES.early * MINUTE : cameOf(early) ? null : whole;
  return { ratings: ahead(ratings), figures: ahead(whole) };
}

/** Keeps it for `session`. The build's start mustn't fail for it. */
export async function keepExpected({ DB }: Pick<Env, "DB">, session: string, { ratings, figures }: Expected): Promise<void> {
  await DB.prepare("INSERT INTO evening VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET session = excluded.session, ratings = excluded.ratings, figures = excluded.figures").bind(session, ratings, figures).run();
}

/** The answer's header, as `SESSION RATINGS FIGURES`, with a dash for what isn't known. */
export const EXPECTED = "x-expected";
/** Read again after so long, by each copy of the function, whoever asks. */
const KEPT_FOR = 2 * MINUTE;

const readRow = async (db: Env["DB"]) => db.prepare("SELECT session, ratings, figures FROM evening").first<{ session: string } & Expected>();

/** For the header; null where there's nothing to say, or it can't be had. */
export function makeExpected({ DB }: Pick<Env, "DB">) {
  let said: string | null = null, next = 0;
  return async (now = Date.now()): Promise<string | null> => {
    if (now < next) return said;
    next = now + KEPT_FOR;
    const row = await readRow(DB).catch(() => null);
    const ahead = (at: number | null) => (at !== null && at > now ? at : "-");
    said = row && [row.ratings, row.figures].some((at) => at !== null && at > now) ? `${row.session} ${ahead(row.ratings)} ${ahead(row.figures)}` : null;
    return said;
  };
}
