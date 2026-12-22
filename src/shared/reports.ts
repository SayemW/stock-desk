// Reports over all stocks, from cached daily bars.
import { priceFigures, yearExtremes } from "./series.ts";
import type { Bar, Report, ReportName, Row } from "./types.ts";

/** What a stock needs for the top ratings: the combined rating, and each of strength and earnings. */
export const TOP = { combined: 95, parts: 80 };

export const REPORTS: Record<ReportName, string> = {
  "new-highs": "New highs vs prior 252 sessions",
  "volume-leaders": "Volume increases vs prior 50 sessions",
  "just-reported": "Results announced in the past week",
  expected: "Results expected within two weeks, going by last year's day",
  "top-rated": `Combined ${TOP.combined}+, 12-month strength and EPS rating ${TOP.parts}+`,
};

/** Thinner or cheaper stocks than this are left out: their moves say little. */
export const MIN_PRICE = 10;
export const MIN_VOLUME = 100_000;

interface Hit {
  report: ReportName;
  /** Rows are listed from the highest. */
  rank: number;
  row: Row;
}

function eligible(bars: Bar[]) {
  return bars.length >= 51 && bars.at(-1)!.close >= MIN_PRICE &&
    bars.slice(-51, -1).reduce((sum, b) => sum + b.volume, 0) / 50 >= MIN_VOLUME;
}

/** Collects the reports one stock at a time. */
export function reportBuilder() {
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
      // The server adds cached company figures when the report opens.
      const row: Row = { symbol, name, ...priceFigures(bars), epsChange: null, salesChange: null };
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
