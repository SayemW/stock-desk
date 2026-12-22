// The Technical panel: how far the price has moved, and how strong the stock has been against others.
import type { StockValues } from "../shared/measure-types.ts";
import { NAMES } from "../shared/names.ts";
import { dailyRange, percentChange } from "../shared/series.ts";
import type { RatingReport } from "../shared/strength.ts";
import type { Bar } from "../shared/types.ts";
import { api } from "./api.ts";
import { direction, el, signed } from "./format.ts";
import { figures, section, type Line } from "./panel-parts.ts";
import type { Panel } from "./panels.ts";

/** In trading days. */
const SPANS = [["Day", 1], ["Week", 5], ["Month", 21], ["Quarter", 63]] as const;
const BEFORE = ["A week ago", "Four weeks ago", "Six months ago", "A year ago"];

export function changes(bars: readonly Bar[]): Line[] {
  const last = bars.at(-1)!, year = last.time.slice(0, 4);
  const line = (name: string, before: Bar | undefined): Line => {
    const value = before && before.close > 0 ? percentChange(last.close, before.close) : null;
    return [name, signed(value), direction(value)];
  };
  // From the last close of the year before.
  return [...SPANS.map(([name, back]) => line(name, bars.at(-1 - back))), line("This year", bars.findLast((b) => b.time.slice(0, 4) < year))];
}

const rating = (x: unknown) => (typeof x === "number" ? String(x) : "—");

export function strengthLines(symbol: string, report: RatingReport): Line[] {
  return [["Now", rating(report?.ratings[symbol]?.months12)], ...BEFORE.map((name, i): Line => [name, rating(report?.prior[i]?.ranks[symbol])])];
}

export function technicalPanel(getRatings: () => RatingReport): Panel {
  return {
    id: "technical",
    title: "Technical",
    async render(root, { symbol, history, error }) {
      if (!history?.bars.length) {
        if (error) root.append(el("p", error));
        return;
      }
      const report = getRatings(), own = report?.ratings[symbol];
      const range = dailyRange(history.bars);
      root.append(...section("Change", figures(changes(history.bars))), ...section(NAMES.strength12.name, figures(strengthLines(symbol, report))));
      // Only the last line has to be asked for.
      const values = symbol.startsWith("^") ? null : await api<StockValues>(`values/${encodeURIComponent(symbol)}`).catch(() => null);
      const high = values?.values.lineHigh;
      root.append(...section("Also", figures([
        [NAMES.strength6.name, rating(own?.months6)],
        [NAMES.strength3.name, rating(own?.months3)],
        ["RS line at a 52-week high", typeof high === "boolean" ? (high ? "Yes" : "No") : "—"],
        [NAMES.range.name, range === null ? "—" : `${range.toFixed(1)}%`],
      ])));
    },
  };
}
