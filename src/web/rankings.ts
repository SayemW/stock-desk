// The rankings of all stocks and how far the downloads are, asked for again as they fill in.
import type { BulkStatus } from "../server/bulk.ts";
import type { CompanyStatus } from "../server/companies.ts";
import type { Grades } from "../shared/combined.ts";
import { missingDay } from "../shared/due.ts";
import type { Filling } from "../shared/first-words.ts";
import type { RatingReport } from "../shared/strength.ts";
import { api } from "./api.ts";
import type { Scores } from "./desk.ts";
import { fromFiles } from "./files.ts";
import { dayText } from "./format.ts";
import { pastDay } from "./past.ts";

type Status = BulkStatus & { companies: CompanyStatus; ranking: boolean; /** Newer data may still come from a look under way. */ looking: boolean; lateSince: string | null; /** What to say during the first download of all prices, and how far it is. */ first?: Late | null; filling?: Filling | null; ratingsFrom: string | null; /** Only where the figures come from ready-made files. */ night?: string | null };

export interface Rankings {
  prices: BulkStatus & { filling?: Filling | null } | null;
  /** The session the ratings are of; null while there are none. */
  day: string | null;
  scores: (symbol: string) => Scores;
}

const WORKING = 5000;
const SETTLED = 300_000;

/** What the top bar says of the data, and a sentence about it: that it's of an older day than it should be, or still on its way for the first time. */
export interface Late { textContent: string; title: string; className?: string }

function lateBy(day: string | null, companies: string | null = null): Late | null {
  const missing = day === null ? null : missingDay(day, Date.now());
  const old = missing ? day : companies;
  if (!old) return null;
  const of = `of ${dayText(old)}`;
  return { textContent: `Data ${of}`, title: missing ? `Prices and ratings are ${of}. Those of ${dayText(missing)} are due.` : `Company figures are ${of}: the daily update is late.` };
}

/** How far the downloads are. */
function progress({ running, loaded, noData, expected, companies, ratingsFrom, filling }: Status): string {
  const now = filling ? "" : running ? `Downloading all stocks: ${loaded + noData} of ${expected}`
    : companies.running ? `Company figures: ${companies.loaded + companies.noData} of ${companies.expected}` : "";
  return [now, ratingsFrom && `Ratings from ${ratingsFrom} until new ones are ready`].filter(Boolean).join(" · ");
}

/** Nothing is late while it's on its way. */
const lateNow = (status: Status, day: string | null): Late | null => status.first ?? (status.looking || progress(status) ? null : lateBy(day, status.lateSince));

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
export function followRankings(changed: (rankings: Rankings, progress: string, late?: Late | null) => void) {
  let timer: number | undefined;

  /** A past day's ratings don't change, so they're asked for once. */
  async function lookBack() {
    changed(NONE, "Working out that day's ratings…");
    const day = pastDay(), made = await fromFiles<Omit<Rankings, "prices">>("scores", undefined, day).catch(() => null);
    if (day !== pastDay()) return;
    if (made) return changed({ prices: null, ...made.answer }, "");
    const ratings = await askRatings();
    changed(withScores(null, { ratings, grades: null }), ratings ? "" : "That day's ratings couldn't be worked out");
  }

  async function look() {
    if (pastDay()) return lookBack();
    const status = await api<Status>("status").catch(() => null);
    // The page has gone to a past day meanwhile, which was looked up then.
    if (pastDay()) return;
    if (status?.night) {
      const found = await api<Omit<Rankings, "prices">>("scores");
      changed({ prices: status, ...found }, "", lateBy(found.day));
    }
    else if (status) {
      const found = await (status.ratingsFrom ? fetchPublished(status.ratingsFrom) : fetchOwn(status));
      changed(withScores(status, found), progress(status), lateNow(status, found.ratings?.date ?? null));
    }
    const settled = status && !status.running && !status.companies.running && !status.ranking && !status.looking;
    clearTimeout(timer);
    timer = window.setTimeout(() => void look(), settled ? SETTLED : WORKING);
  }
  /** `quiet` where only newer ratings are there: what is shown stays until then. */
  return (quiet = false) => {
    clearTimeout(timer);
    if (!pastDay() && !quiet) changed(NONE, "");
    void look();
  };
}
