// EPS and sales in a strip under the chart, each period's figures between the bars it ran from and to.
import { LineSeries, type IChartApi, type ISeriesApi, type ISeriesPrimitive, type Time } from "lightweight-charts";
import type { Period } from "../shared/types.ts";
import { amount, signed } from "./format.ts";

export interface Column {
  /** The last bar of the period before, or null for the first. */
  from: string | null;
  to: string;
  period: Period;
}

/** Each period that ends within the bars, oldest first, with the bars it lies between. */
export function columns(periods: readonly Period[], times: readonly string[]): Column[] {
  const out: Column[] = [];
  let from: string | null = null;
  for (const period of periods) {
    const to = times.findLast((time) => time <= period.end);
    // A period before the first bar, or with no bar of its own, has no room.
    if (!to || to === from) continue;
    out.push({ from, to, period });
    from = to;
  }
  return out;
}

export interface StripColors {
  text: string;
  up: string;
  down: string;
  line: string;
  background: string;
}

/** The chart library's logo has the bottom left corner. */
const LOGO = 48;

export function stripPrimitive(chart: IChartApi, data: () => { columns: Column[]; unit: string }, colors: StripColors) {
  return {
    paneViews: () => [{
      renderer: () => ({
        draw: (target) => target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          const { columns: shown, unit } = data();
          if (!shown.length) return;
          context.font = "11px system-ui, sans-serif";
          context.textBaseline = "middle";
          const rows = [
            { y: mediaSize.height * 0.3, name: `${unit} EPS`, value: (p: Period) => (p.eps === null ? "—" : `${p.eps.toFixed(2)}${p.epsDerived ? "*" : ""}`), change: (p: Period) => p.epsChange },
            { y: mediaSize.height * 0.72, name: `${unit} sales`, value: (p: Period) => (p.sales === null ? "—" : `${amount(p.sales)}${p.salesDerived ? "*" : ""}`), change: (p: Period) => p.salesChange },
          ];
          // The rows' names stay at the left, so the columns keep clear of them.
          const margin = LOGO + Math.max(...rows.map((r) => context.measureText(r.name).width)) + 8;
          for (const { from, to, period } of shown) {
            const end = chart.timeScale().timeToCoordinate(to as Time);
            const start = from === null ? null : chart.timeScale().timeToCoordinate(from as Time);
            if (end === null || end < margin) continue;
            context.fillStyle = colors.line;
            context.fillRect(Math.round(end), 0, 1, mediaSize.height);
            const left = Math.max(margin, start ?? margin), right = Math.min(mediaSize.width, end);
            for (const row of rows) {
              const value = row.value(period);
              const change = row.change(period);
              const percent = change === null ? "" : signed(change);
              // Both where there's room, otherwise the change, which is what's compared.
              const fits = (text: string) => context.measureText(text).width + 6 <= right - left;
              const both = percent ? `${value}  ${percent}` : value;
              const [first, second] = fits(both) ? [value, percent] : fits(percent || value) ? (percent ? ["", percent] : [value, ""]) : ["", ""];
              const gap = first && second ? context.measureText("  ").width : 0;
              let x = (left + right - context.measureText(first).width - gap - context.measureText(second).width) / 2;
              context.fillStyle = colors.text;
              context.fillText(first, x, row.y);
              x += context.measureText(first).width + gap;
              context.fillStyle = (change ?? 0) < 0 ? colors.down : colors.up;
              context.fillText(second, x, row.y);
            }
          }
          context.fillStyle = colors.background;
          context.fillRect(0, 0, margin - 2, mediaSize.height);
          context.fillStyle = colors.text;
          for (const row of rows) context.fillText(row.name, LOGO, row.y);
        }),
      }),
    }],
  } satisfies ISeriesPrimitive<Time>;
}

export function makeFiguresStrip(chart: IChartApi, colors: StripColors) {
  let series: ISeriesApi<"Line"> | null = null;
  let current = { columns: [] as Column[], unit: "" };

  return {
    /** `periods` oldest first; null takes the strip away, as for an index. */
    show(periods: readonly Period[] | null, times: string[], unit: string) {
      if (!periods) {
        // The pane goes with its only series.
        if (series) chart.removeSeries(series);
        series = null;
        return;
      }
      current = { columns: columns(periods, times), unit };
      if (!series) {
        series = chart.addSeries(LineSeries, { priceLineVisible: false, lastValueVisible: false }, 2);
        series.attachPrimitive(stripPrimitive(chart, () => current, colors));
        chart.panes()[2]!.setStretchFactor(0.45);
      }
      series.setData(times.map((time) => ({ time: time as Time })));
    },
  };
}
