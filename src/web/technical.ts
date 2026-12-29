// The Technical panel: how far the price has moved, and how strong the stock has been against others.
import type { StockValues } from "../shared/measure-types.ts";
import { NAMES } from "../shared/names.ts";
import { closeBefore, dailyRange, percentChange } from "../shared/series.ts";
import type { Rated } from "../shared/strength.ts";
import type { Bar } from "../shared/types.ts";
import { api } from "./api.ts";
import { direction, el, signed } from "./format.ts";
import { aFund } from "./fund-word.ts";
import { figures, section, type Line } from "./panel-parts.ts";
import type { Panel } from "./panels.ts";

/** In trading days. */
const SPANS = [["Day", 1], ["Week", 5], ["Month", 21], ["Quarter", 63]] as const;
const BEFORE = ["A week ago", "Four weeks ago", "Six months ago", "A year ago"];

export function changes(bars: readonly Bar[]): Line[] {
  const last = bars.at(-1)!, year = last.time.slice(0, 4);
  const line = (name: string, before: number | null | undefined): Line => {
    const value = before && before > 0 ? percentChange(last.close, before) : null;
    return [name, signed(value), direction(value)];
  };
  // From the last close of the year before.
  return [...SPANS.map(([name, back]) => line(name, back === 1 ? closeBefore(last, bars.at(-2)) : bars.at(-1 - back)?.close)), line("This year", bars.findLast((b) => b.time.slice(0, 4) < year)?.close)];
}

const widthOf = (bars: readonly Bar[]): Line => {
  const range = dailyRange(bars);
  return [NAMES.range.name, range === null ? "—" : `${range.toFixed(1)}%`];
};
const rating = (x: unknown) => (typeof x === "number" ? String(x) : "—");

export function strengthLines(now: unknown, before: Rated["before"]): Line[] {
  return [["Now", rating(now)], ...BEFORE.map((name, i): Line => [name, rating(before[i]?.rank)])];
}

export function technicalPanel(): Panel {
  /** The lines that end on today's price, and whose they are. */
  let moving: { symbol: string; lines: HTMLElement } | null = null;
  return {
    id: "technical",
    title: "Technical",
    async render(root, { symbol, history, error }) {
      if (!history?.bars.length) {
        if (error) root.append(el("p", error));
        return;
      }
      const lines = figures(changes(history.bars));
      moving = { symbol, lines };
      root.append(...section("Change", lines));
      const width = widthOf(history.bars);
      if (!symbol.startsWith("^") && await aFund(symbol)) return root.append(...section("Also", figures([width])));
      const about = <T>(name: string) => (symbol.startsWith("^") ? null : api<T>(`${name}/${encodeURIComponent(symbol)}`).catch(() => null));
      const [found, rated] = await Promise.all([about<StockValues>("values"), about<Rated>("rated")]);
      const values = found?.values, high = values?.lineHigh;
      root.append(...section(NAMES.strength12.name, figures(strengthLines(values?.strength12, rated?.before ?? []))));
      root.append(...section("Also", figures([
        [NAMES.strength6.name, rating(values?.strength6)],
        [NAMES.strength3.name, rating(values?.strength3)],
        ["RS line at a 52-week high", typeof high === "boolean" ? (high ? "Yes" : "No") : "—"],
        width,
      ])));
    },
    moved({ symbol, history }) {
      if (history && moving?.symbol === symbol) moving.lines.replaceChildren(...figures(changes(history.bars)).children);
    },
  };
}
