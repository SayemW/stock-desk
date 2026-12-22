// The rankings of all stocks and how far the downloads are, asked for again as they fill in.
import type { BulkStatus } from "../server/bulk.ts";
import type { CompanyStatus } from "../server/companies.ts";
import type { Grades } from "../shared/combined.ts";
import type { RatingReport } from "../shared/strength.ts";
import { api } from "./api.ts";

type Status = BulkStatus & { companies: CompanyStatus; ranking: boolean; lateSince: string | null; ratingsFrom: string | null };

export interface Rankings {
  prices: BulkStatus | null;
  ratings: RatingReport;
  grades: Grades | null;
}

const WORKING = 5000;
const SETTLED = 300_000;

/** How far the downloads are. */
function downloads({ running, loaded, noData, expected, companies, lateSince }: Status): string {
  if (running) return `Downloading all stocks: ${loaded + noData} of ${expected}`;
  if (companies.running) return `Company figures: ${companies.loaded + companies.noData} of ${companies.expected}`;
  return lateSince ? `Company figures are from ${lateSince}: the daily update is late` : "";
}

function progress(status: Status): string {
  const from = status.ratingsFrom && `Ratings from ${status.ratingsFrom} until new ones are ready`;
  return [downloads(status), from].filter(Boolean).join(" · ");
}

const askRatings = () => api<RatingReport>("ratings").catch(() => null);
const askGrades = () => api<Grades>("company-ratings").catch(() => null);

/** The published ratings on the page: the same all through a download, and a megabyte or more. */
let published: Omit<Rankings, "prices"> | null = null;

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

/** Calls `changed` with each new set, more often while they're being worked out. */
export function followRankings(changed: (rankings: Rankings, progress: string) => void) {
  async function look() {
    const status = await api<Status>("status").catch(() => null);
    if (status) {
      const found = await (status.ratingsFrom ? fetchPublished(status.ratingsFrom) : fetchOwn(status));
      changed({ prices: status, ...found }, progress(status));
    }
    const settled = status && !status.running && !status.companies.running && !status.ranking;
    setTimeout(() => void look(), settled ? SETTLED : WORKING);
  }
  void look();
}
