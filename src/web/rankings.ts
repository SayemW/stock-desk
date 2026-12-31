// The rankings of all stocks and how far the downloads are, asked for again as they fill in.
import type { BulkStatus } from "../server/bulk.ts";
import type { CompanyStatus } from "../server/companies.ts";
import type { Grades } from "../shared/combined.ts";
import type { Arriving } from "../shared/arriving.ts";
import type { RatingReport } from "../shared/strength.ts";
import { api } from "./api.ts";
import type { Known } from "./arriving.ts";
import type { Scores } from "./desk.ts";
import { fromFiles, roundNow } from "./files.ts";
import { pastDay } from "./past.ts";

type Status = BulkStatus & { companies: CompanyStatus; ranking: boolean; /** Newer data may still come from a look under way. */ looking: boolean; lateSince: string | null; lacking?: number; arriving?: Arriving | null; ratingsFrom: string | null; /** Only where the figures come from ready-made files. */ night?: string | null };

export interface Rankings {
  prices: BulkStatus & { arriving?: Arriving | null } | null;
  /** The session the ratings are of; null while there are none. */
  day: string | null;
  scores: (symbol: string) => Scores;
}

const WORKING = 5000;
const SETTLED = 300_000;
/** On one's own computer a look at how far everything is costs nothing, and data may begin to come at any time. */
const AT_HOME = 30_000;

/** How far the downloads are, for the menu. The first prices, and those after days away, have the sign in the top bar. */
function progress({ running, loaded, noData, expected, companies, ratingsFrom, arriving }: Status): string {
  const left = arriving?.minutes, now = arriving && arriving.what !== "days" ? "" : running ? `Downloading all stocks: ${loaded + noData} of ${expected}${left ? `, about ${left} min left` : ""}`
    : companies.running ? `Company figures: ${companies.loaded + companies.noData} of ${companies.expected}` : "";
  return [now, ratingsFrom && `Ratings from ${ratingsFrom} until new ones are ready`].filter(Boolean).join(" · ");
}

const askRatings = () => api<RatingReport>("ratings").catch(() => null);
const askGrades = () => api<Grades>("company-ratings").catch(() => null);

interface Reports { ratings: RatingReport; grades: Grades | null }

const withScores = (prices: Rankings["prices"], { ratings, grades }: Reports): Rankings => ({
  prices, day: ratings?.date ?? null,
  scores: (symbol) => ({
    combined: grades?.strength?.combined[symbol] ?? null,
    strength: ratings?.ratings[symbol]?.months12 ?? null,
    earnings: grades?.ranks[symbol]?.earnings ?? null,
  }),
});

/** The published ratings on the page: the same all through a download, and a megabyte or more. */
let published: Reports | null = null;

async function fetchPublished(from: string) {
  if (published?.ratings?.date === from) return published;
  const [ratings, grades] = await Promise.all([askRatings(), askGrades()]);
  const whole = ratings?.date === from && grades?.strength?.date === from;
  // Null if ours took over between the questions: the next look finds those.
  published = whole ? { ratings, grades } : null;
  return published ?? { ratings: null, grades: null };
}

async function fetchOwn(status: Status) {
  const [ratings, grades] = await Promise.all([status.complete ? askRatings() : null, status.companies.complete ? askGrades() : null]);
  // The combined rating of another day's prices would contradict the strength beside it.
  if (grades && (!ratings || ratings.date !== grades.strength?.date)) delete grades.strength;
  return { ratings, grades };
}

export const NONE = withScores(null, { ratings: null, grades: null });

/** Calls `changed` with each new set, more often while they're being worked out. Begins, or begins anew for another day, when what it returns is called. */
export function followRankings(changed: (rankings: Rankings, progress: string, known?: Known) => void) {
  let timer: number | undefined, last = "", since = 0;

  /** A past day's ratings don't change, so they're asked for once. */
  async function lookBack() {
    changed(NONE, "Working out that day's ratings…");
    const day = pastDay(), made = await fromFiles<Omit<Rankings, "prices">>("scores", undefined, day).catch(() => null);
    if (day !== pastDay()) return;
    if (made) return changed({ prices: null, ...made.answer }, "");
    const ratings = await askRatings();
    changed(withScores(null, { ratings, grades: null }), ratings ? "" : "That day's ratings couldn't be worked out");
  }

  const again = (ms: number) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => void look(), ms);
  };

  async function show(status: Status) {
    if (status.night) {
      const found = await api<Omit<Rankings, "prices">>("scores");
      return changed({ prices: status, ...found }, "", { day: found.day, round: roundNow() });
    }
    const found = await (status.ratingsFrom ? fetchPublished(status.ratingsFrom) : fetchOwn(status)), said = progress(status);
    changed(withScores(status, found), said, { arriving: status.arriving, day: found.ratings?.date ?? null, companies: status.lateSince, lacking: status.lacking, busy: status.looking || !!said });
  }

  async function look() {
    if (pastDay()) return lookBack();
    const status = await api<Status>("status").catch(() => null);
    // The page has gone to a past day meanwhile, which was looked up then.
    if (pastDay()) return;
    if (!status) return again(WORKING);
    const text = JSON.stringify(status), isSettled = !(status.running || status.companies.running || status.ranking || status.looking);
    // Nothing new, so the ratings aren't asked for either; now and then they are all the same.
    if (text === last && Date.now() - since < SETTLED) return again(AT_HOME);
    since = Date.now();
    // Without an answer about the ratings, the next look asks for them again.
    const isShown = await show(status).then(() => true, () => false);
    last = isShown && isSettled && !status.night ? text : "";
    again(!isSettled ? WORKING : status.night ? SETTLED : AT_HOME);
  }
  /** `quiet` where only newer ratings are there: what is shown stays until then. */
  return (quiet = false) => {
    clearTimeout(timer);
    last = "";
    if (!pastDay() && !quiet) changed(NONE, "");
    void look();
  };
}
