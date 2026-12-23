// Reports over all stocks, from cached daily bars.
import { findBases, PATTERNS } from "./bases.ts";
import { NAMES } from "./names.ts";
import { TREND_REPORTS } from "./trend-reports.ts";
import { hasVolume, priceFigures, yearExtremes } from "./series.ts";
import type { Bar, Report, ReportName, Row } from "./types.ts";

/** What a stock needs for the top ratings: the combined rating, and each of strength and earnings. */
export const TOP = { combined: 95, parts: 80 };

export const REPORTS: Record<ReportName, string> = {
  "near-buy-point": "Near a buy point",
  "breaking-out": "Breaking out today",
  "new-highs": "New highs vs prior 252 sessions",
  "volume-leaders": "Volume increases vs prior 50 sessions",
  "just-reported": "Results announced in the past week",
  expected: "Results expected within two weeks, going by last year's day",
  "top-rated": `${NAMES.combined.name} ${TOP.combined}+, ${NAMES.strength12.name} and ${NAMES.earnings.name} ${TOP.parts}+`,
  "trend-5-months": TREND_REPORTS["trend-5-months"].title,
  "trend-1-month": TREND_REPORTS["trend-1-month"].title,
};

/** Whether there is such a report: two of them only while patterns are switched on. */
export const isReport = (name: string): name is ReportName =>
  Object.hasOwn(REPORTS, name) && (PATTERNS || (name !== "near-buy-point" && name !== "breaking-out"));

/** Thinner or cheaper stocks than this are left out: their patterns say little. */
export const MIN_PRICE = 10;
export const MIN_VOLUME = 100_000;
/** How far under the buy point still counts as near. */
const NEAR = 0.05;

interface Hit {
  report: ReportName;
  /** Rows are listed from the highest. */
  rank: number;
  row: Row;
}

function eligible(bars: Bar[]) {
  return bars.length >= 51 && bars.at(-1)!.close >= MIN_PRICE &&
    bars.slice(0, -1).filter(hasVolume).slice(-50).reduce((sum, b) => sum + b.volume, 0) / 50 >= MIN_VOLUME;
}

export function judge(symbol: string, name: string, bars: Bar[]): Hit | null {
  return eligible(bars) ? baseHit(symbol, name, bars) : null;
}

function baseHit(symbol: string, name: string, bars: Bar[]): Hit | null {
  const last = bars.at(-1)!;
  const base = findBases(bars).at(-1);
  if (!base) return null;
  // The server adds cached company figures when the report opens.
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
export function reportBuilder(patterns = PATTERNS) {
  const hits: Hit[] = [];
  let latest = "";
  let covered = 0;
  return {
    add(symbol: string, name: string, bars: Bar[]) {
      const last = bars.at(-1);
      if (!last || last.time < latest) return;
      if (last.time > latest) {
        latest = last.time;
        covered = 0;
        hits.length = 0;
      }
      covered++;
      if (!eligible(bars)) return;
      const base = patterns ? baseHit(symbol, name, bars) : null;
      if (base) hits.push(base);
      const row = base?.row ?? { symbol, name, ...priceFigures(bars), epsChange: null, salesChange: null };
      const volume = row.volumeVsAverage;
      if (volume !== null && volume > 0) hits.push({ report: "volume-leaders", rank: volume, row });

      if (yearExtremes(bars).high) {
        hits.push({ report: "new-highs", rank: row.change ?? -Infinity, row });
      }
    },
    finish() {
      hits.sort((a, b) => b.rank - a.rank || a.row.symbol.localeCompare(b.row.symbol));
      return (name: ReportName): Pick<Report, "title" | "rows" | "covered" | "asOf"> => ({
        title: REPORTS[name],
        rows: hits.filter(h => h.report === name).map(h => h.row),
        covered,
        asOf: latest || null,
      });
    },
  };
}
