// Reports over all stocks, from their bases.
import { findBases } from "./bases.ts";
import { priceFigures } from "./series.ts";
import type { Bar, Report, ReportName, Row } from "./types.ts";

export const REPORTS: Record<ReportName, string> = {
  "near-buy-point": "Near a buy point",
  "breaking-out": "Breaking out today",
};

/** Thinner or cheaper stocks than this are left out: their patterns say little. */
const MIN_PRICE = 10;
const MIN_VOLUME = 100_000;
/** How far under the buy point still counts as near. */
const NEAR = 0.05;

interface Hit {
  report: ReportName;
  /** Rows are listed from the highest. */
  rank: number;
  row: Row;
}

/** What one stock adds to the reports, going by its last bar. */
export function judge(symbol: string, name: string, bars: Bar[]): Hit | null {
  const last = bars.at(-1);
  if (!last || last.close < MIN_PRICE || bars.length < 51) return null;
  if (bars.slice(-51, -1).reduce((sum, b) => sum + b.volume, 0) / 50 < MIN_VOLUME) return null;
  const base = findBases(bars).at(-1);
  if (!base) return null;
  // No company figures: asking SEC about every stock would take too long.
  const row = (): Row => ({ symbol, name, ...priceFigures(bars), epsChange: null, salesChange: null });
  if (base.status === "broken out" && base.end === last.time) {
    return { report: "breaking-out", rank: base.volumeRatio ?? 0, row: row() };
  }
  if (base.status === "forming" && last.close <= base.pivot && last.close >= base.pivot * (1 - NEAR)) {
    return { report: "near-buy-point", rank: last.close / base.pivot, row: row() };
  }
  return null;
}

/** Collects the reports one stock at a time. */
export function reportBuilder() {
  const hits: (Hit & { day: string })[] = [];
  let latest = "";
  let covered = 0;
  return {
    add(symbol: string, name: string, bars: Bar[]) {
      const day = bars.at(-1)?.time;
      if (!day) return;
      covered++;
      if (day > latest) latest = day;
      const hit = judge(symbol, name, bars);
      if (hit) hits.push({ ...hit, day });
    },
    finish() {
      return (name: ReportName): Pick<Report, "title" | "rows" | "covered" | "asOf"> => ({
        title: REPORTS[name],
        // A stock that didn't trade in the latest session has nothing to say about today.
        rows: hits.filter((h) => h.report === name && h.day === latest).sort((a, b) => b.rank - a.rank).map((h) => h.row),
        covered,
        asOf: latest || null,
      });
    },
  };
}
