// EPS, sales and margin in a strip under the chart, each period's figures between the bars it ran from and to.
import { LineSeries, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { isMarked, officialPeriod, yearBeforeEps } from "../shared/shown-eps.ts";
import type { Period } from "../shared/types.ts";
import { keepHeights, type Fitted } from "./chart-heights.ts";
import { LOSS, markOf } from "./eps-mark.ts";
import { amount, signed } from "./format.ts";
import { overlay, type Scope } from "./overlay.ts";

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

/** The same period a year earlier. */
export function yearBefore(periods: readonly Period[], period: Period): Period | undefined {
  return periods.find((p) => Math.abs((Date.parse(period.end) - Date.parse(p.end)) / 86_400_000 - 365) <= 20);
}

export interface StripColors {
  text: string;
  up: string;
  down: string;
  border: string;
  background: string;
}

interface Row {
  name: string;
  of: (p: Period) => number | null;
  show: (value: number) => string;
  change: (p: Period) => number | null;
}

const ROWS: Row[] = [
  { name: "EPS", of: (p) => p.eps, show: (v) => v.toFixed(2), change: (p) => p.epsChange },
  { name: "sales", of: (p) => p.sales, show: amount, change: (p) => p.salesChange },
  { name: "Margin", of: (p) => p.margin ?? null, show: (v) => `${v.toFixed(1)}%`, change: () => null },
];

/** What a row says of one period: the figure alone, beside the year before's, and the change. */
interface Cell {
  /** That the figures are adjusted or estimated; "" for official ones. */
  mark: string;
  now: string;
  both: string;
  percent: string;
  change: number | null;
}

function cell(row: Row, period: Period, before: Period | undefined): Cell {
  const isEps = row.name === "EPS", mark = isEps && period.eps !== null ? markOf(period) : "";
  const value = row.of(period), then = isEps ? yearBeforeEps(period, before) : before ? row.of(before) : null, change = row.change(period);
  const now = value === null ? "—" : row.show(value);
  return { mark, now, both: then === null ? now : `${now} vs ${row.show(then)}`, percent: change === null ? "" : (isEps && period.epsFromLoss ? LOSS : "") + signed(change), change };
}

/** The chart library's logo has the bottom left corner. */
const LOGO = 48;
/** What a row needs to be read. */
const ROW = 14;

/** The middle of each row that fits in a strip this high; the last ones go first. */
export function rowMiddles(height: number): number[] {
  const count = Math.max(1, Math.min(ROWS.length, Math.floor(height / ROW)));
  return Array.from({ length: count }, (_, i) => (height * (i + 0.5)) / count);
}

/** A cell in the middle of its room, with as much as fits: both years and the change, then less. */
function drawCell(context: CanvasRenderingContext2D, { mark, now, both, percent, change }: Cell, [left, right]: [number, number], y: number, colors: StripColors) {
  const width = (text: string) => context.measureText(text).width;
  const choices: [string, string][] = [[mark + both, percent], [mark + now, percent], ["", mark + (percent || now)], ["", percent || now]];
  const chosen = choices.find(([figure, after]) => width(`${figure}  ${after}`.trim()) + 6 <= right - left);
  if (!chosen) return;
  const [figure, after] = chosen;
  const before = figure ? width(after ? `${figure}  ` : figure) : 0;
  const x = (left + right - before - width(after)) / 2;
  context.fillStyle = colors.text;
  context.fillText(figure, x, y);
  if (change !== null) context.fillStyle = change < 0 ? colors.down : colors.up;
  context.fillText(after, x + before, y);
}

export interface Strip {
  /** `official` are the cells while one points at them, where the earnings shown are adjusted. */
  columns: { from: string | null; to: string; cells: Cell[]; official?: Cell[] }[];
  names: string[];
}

/** All the strip's text, made once and not at every redraw. */
export function stripOf(periods: readonly Period[], times: readonly string[], unit: string, currency = ""): Strip {
  return {
    columns: columns(periods, times).map(({ from, to, period }) => {
      const before = yearBefore(periods, period);
      const cellsOf = (p: Period) => ROWS.map((row) => cell(row, p, before));
      return { from, to, cells: cellsOf(period), ...(isMarked(period) && { official: cellsOf(officialPeriod(period)).map((c, i) => (i ? c : { ...c, mark: "official " })) }) };
    }),
    names: ROWS.map((row) => (row.name === "Margin" ? row.name : [unit, row.name, currency].filter(Boolean).join(" "))),
  };
}

export function drawStrip({ context, mediaSize }: Scope, strip: Strip, x: (time: string) => number | null, colors: StripColors, pointed: string | null = null) {
  // On a low chart the strip has gone.
  if (!strip.columns.length || mediaSize.height < ROW) return;
  context.font = "11px system-ui, sans-serif";
  context.textBaseline = "middle";
  const middles = rowMiddles(mediaSize.height);
  // The rows' names stay at the left, so the columns keep clear of them.
  const margin = LOGO + Math.max(...strip.names.map((name) => context.measureText(name).width)) + 8;
  for (const { from, to, cells: usual, official } of strip.columns) {
    const cells = to === pointed && official ? official : usual;
    const end = x(to), start = from === null ? null : x(from);
    if (end === null || end < margin) continue;
    if (start !== null && start > mediaSize.width) break;
    context.fillStyle = colors.border;
    context.fillRect(Math.round(end), 0, 1, mediaSize.height);
    const room: [number, number] = [Math.max(margin, start ?? margin), Math.min(mediaSize.width, end)];
    middles.forEach((y, i) => drawCell(context, cells[i]!, room, y, colors));
  }
  context.fillStyle = colors.background;
  context.fillRect(0, 0, margin - 2, mediaSize.height);
  context.fillStyle = colors.text;
  middles.forEach((y, i) => context.fillText(strip.names[i]!, LOGO, y));
}

export function makeFiguresStrip(chart: IChartApi, colors: StripColors, fitted: (now: Fitted) => void) {
  let series: ISeriesApi<"Line"> | null = null;
  let strip: Strip = { columns: [], names: [] };
  let held: string[] = [];
  let redraw = () => {};
  let pointed: string | null = null;
  const x = (time: string) => chart.timeScale().timeToCoordinate(time as Time);
  const heights = keepHeights(chart, fitted, () => series?.getPane() ?? null);

  chart.subscribeCrosshairMove(({ time, paneIndex }) => {
    const inside = series !== null && time !== undefined && paneIndex === series.getPane().paneIndex();
    const next = inside ? strip.columns.find((c) => String(time) <= c.to)?.to ?? null : null;
    if (next === pointed) return;
    pointed = next;
    redraw();
  });

  return {
    /** To be called when other panes have come or gone. */
    fit: heights.soon,
    /** The same at once, for a chart that has its new size already. */
    fitNow: heights.now,
    /** `periods` oldest first; null takes the strip away, as for an index. */
    show(periods: readonly Period[] | null, times: string[], unit: string, currency?: string) {
      if (!periods) {
        // The pane goes with its only series.
        if (series) chart.removeSeries(series);
        series = null;
        heights.soon();
        return;
      }
      strip = stripOf(periods, times, unit, currency);
      if (!series) {
        series = chart.addSeries(LineSeries, { priceLineVisible: false, lastValueVisible: false }, chart.panes().length);
        held = [];
        redraw = overlay(series, (scope) => drawStrip(scope, strip, x, colors, pointed));
        heights.soon();
      }
      // The figures come after the prices, for the same bars: then only the text is new.
      if (times.length === held.length && times.every((time, i) => time === held[i])) return redraw();
      held = times;
      series.setData(times.map((time) => ({ time: time as Time })));
    },
  };
}
