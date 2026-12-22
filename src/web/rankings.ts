// The rankings of all stocks and how far the downloads are, asked for again as they fill in.
import type { BulkStatus } from "../server/bulk.ts";
import type { CompanyStatus } from "../server/companies.ts";
import type { Grades } from "../shared/combined.ts";
import type { RatingReport } from "../shared/ratings.ts";
import { api } from "./api.ts";

type Status = BulkStatus & { companies: CompanyStatus; ranking: boolean; lateSince: string | null };

export interface Rankings {
  prices: BulkStatus | null;
  ratings: RatingReport;
  grades: Grades | null;
}

const WORKING = 5000;
const SETTLED = 300_000;

function progress({ running, loaded, noData, expected, companies, lateSince }: Status): string {
  if (running) return `Downloading all stocks: ${loaded + noData} of ${expected}`;
  if (companies.running) return `Company figures: ${companies.loaded + companies.noData} of ${companies.expected}`;
  return lateSince ? `Company figures are from ${lateSince}: the daily update is late` : "";
}

async function fetchRankings(status: Status): Promise<Rankings> {
  const [ratings, grades] = await Promise.all([
    status.complete ? api<RatingReport>("ratings").catch(() => null) : null,
    status.companies.complete ? api<Grades>("company-ratings").catch(() => null) : null,
  ]);
  // The combined rating of another day's prices would contradict the strength beside it.
  if (grades && (!ratings || ratings.date !== grades.strength?.date)) delete grades.strength;
  return { prices: status, ratings, grades };
}

/** Calls `changed` with each new set, more often while they're being worked out. */
export function followRankings(changed: (rankings: Rankings, progress: string) => void) {
  async function look() {
    const status = await api<Status>("status").catch(() => null);
    if (status) changed(await fetchRankings(status), progress(status));
    const settled = status && !status.running && !status.companies.running && !status.ranking;
    setTimeout(() => void look(), settled ? SETTLED : WORKING);
  }
  void look();
}
