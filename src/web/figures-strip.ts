// EPS, sales and margin in a strip under the chart: a box for each period, between the bars it ran from and to.
import { LineSeries, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { isMarked, officialPeriod, yearBeforeEps } from "../shared/shown-eps.ts";
import type { Financials, Period, ShownPeriod } from "../shared/types.ts";
import { keepHeights, type Fitted } from "./chart-heights.ts";
import { figureMark, LOSS, markOf, PRE_SPLIT } from "./eps-mark.ts";
import { amount, month, shortDay, signed } from "./format.ts";
import { overlay, type Scope } from "./overlay.ts";

export interface Column {
  /** The last bar of the period before, or null for the first. */
  from: string | null;
  to: string;
  period: ShownPeriod;
}

/** Each period that ends within the bars, oldest first, with the bars it lies between. */
export function columns(periods: readonly ShownPeriod[], times: readonly string[]): Column[] {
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
  ink: string;
  /** Behind what stands out. */
  pick: string;
}

interface Row {
  name: string;
  of: (p: Period) => number | null;
  show: (value: number) => string;
  change: (p: Period) => number | null;
}

const ROWS: Row[] = [
  { name: "EPS", of: (p) => p.eps, show: (v) => v.toFixed(2), change: (p) => p.epsChange },
  { name: "Sales", of: (p) => p.sales, show: amount, change: (p) => p.salesChange },
  { name: "After-tax margin", of: (p) => p.margin ?? null, show: (v) => `${v.toFixed(1)}%`, change: () => null },
];

/** What a row says of one period: its figure, the year before's, and the change. */
export interface Cell {
  /** That the figures are adjusted or estimated; "" for official ones. For the change alone. */
  mark: string;
  /** With all that stands before it. */
  now: string;
  /** In place of a figure whose mark needs more room than there is: never the figure alone. */
  brief?: string;
  /** "vs 1.30"; "" where there is none. */
  then: string;
  percent: string;
  change: number | null;
}

function cell(row: Row, period: Period, before: Period | undefined): Cell {
  const isEps = row.name === "EPS", has = isEps && period.eps !== null, mark = has ? markOf(period) : "";
  const value = row.of(period), then = isEps ? yearBeforeEps(period, before) : before ? row.of(before) : null, change = row.change(period);
  return {
    mark, now: value === null ? "—" : (has ? figureMark(period) : "") + row.show(value), ...(has && period.beforeSplit && { brief: PRE_SPLIT.trim() }), then: value === null || then === null ? "" : `vs ${row.show(then)}`,
    percent: change === null ? "" : (isEps && period.epsFromLoss ? LOSS : "") + signed(change), change,
  };
}

/** EPS, sales and margin of a period, in this order. */
export const cellsOf = (period: Period, before: Period | undefined): Cell[] => ROWS.map((row) => cell(row, period, before));

/** The chart library's logo has the bottom left corner. */
const LOGO = 48;
/** What a row needs to be read. */
const ROW = 14;
/** Between the columns of a box, and from its edges. */
const GAP = 8, EDGE = 4;

/** The middle of the heading and of each row that fits in a strip this high; the last ones go first. */
export function rowMiddles(height: number): number[] {
  const count = Math.max(1, Math.min(ROWS.length + 1, Math.floor(height / ROW)));
  return Array.from({ length: count }, (_, i) => (height * (i + 0.5)) / count);
}

/** What a box can say, from all of it to the changes alone: the text of each column, row by row. */
const FORMS: ((c: Cell) => string[])[] = [
  (c) => [c.now, c.then, c.percent],
  (c) => [c.now, c.percent],
  (c) => [c.percent ? c.mark + c.percent : c.now],
  (c) => [c.percent || c.now],
  (c) => [c.percent || (c.brief ?? c.now)],
];

/** The columns of a box and how wide each is, with as much as there is room for; null where nothing fits. */
export function fitted(cells: readonly Cell[], room: number, width: (text: string) => number) {
  for (const form of FORMS) {
    const rows = cells.map(form), widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => width(row[i]!))));
    const used = widths.filter((w) => w > 0), all = used.reduce((sum, w) => sum + w, 0) + GAP * Math.max(0, used.length - 1);
    if (all + 2 * EDGE <= room) return { rows, widths, all };
  }
  return null;
}

export interface Box {
  from: string | null;
  to: string;
  /** The period's last day, and that of the one before. */
  end: string;
  after: string | null;
  /** The same heading, the longest first. */
  headings: string[];
  cells: Cell[];
  /** Those while one points at them, where the earnings shown are adjusted. */
  official?: Cell[];
  /** In place of figures that aren't there yet: two lines, the longest first. */
  awaited?: string[][];
}
export interface Strip { boxes: Box[]; names: string[]; /** In place of boxes: why there are none, the longest first. */ why?: string[] }

/** Why a company has no quarters under the chart, though it has years; nothing where it has them, or nothing at all. */
export const whyNone = ({ quarters, years }: Pick<Financials, "quarters" | "years">): string[] =>
  (quarters.length || !years.length ? [] : ["SEC's data has only full years for this company. The monthly chart shows them.", "Only full years at SEC"]);

const awaitedText = (day: string) => [[`reported ${day}`, "figures to follow"], [day, "to follow"], [day, "…"]];

/** All the strip's text, made once and not at every redraw. */
export function stripOf(periods: readonly ShownPeriod[], times: readonly string[], unit: "Quarter" | "Year", currency = ""): Strip {
  const found = columns(periods, times);
  return {
    boxes: found.map(({ from, to, period }, i) => {
      const before = yearBefore(periods, period), ended = month(period.end);
      return {
        from, to, end: period.end, after: found[i - 1]?.period.end ?? null,
        headings: [`${unit} ended ${ended}`, ...(unit === "Quarter" ? [`Qtr ended ${ended}`] : []), ended, ended.replace(" 20", " ’")],
        cells: cellsOf(period, before),
        ...(period.awaited && { awaited: awaitedText(shortDay(period.announced!)) }),
        ...(isMarked(period) && { official: cellsOf(officialPeriod(period), before).map((c, row) => (row ? c : { ...c, mark: "official ", now: `official ${c.now}` })) }),
      };
    }),
    names: ROWS.map((row) => (row.name === "After-tax margin" || !currency ? row.name : `${row.name} ${currency}`)),
  };
}

/** The box of a quarter that has been reported and has no figures yet. */
function drawAwaited(context: CanvasRenderingContext2D, { headings, awaited = [] }: Pick<Box, "headings" | "awaited">, [left, right]: [number, number], middles: number[], colors: StripColors) {
  const width = (text: string) => context.measureText(text).width, room = right - left - 2 * EDGE;
  const lines = awaited.find((form) => form.every((text) => width(text) <= room));
  if (!lines) return;
  const heading = headings.find((text) => width(text) <= room) ?? "", start = (left + right - Math.max(...[heading, ...lines].map(width))) / 2;
  [heading, ...lines].slice(0, middles.length).forEach((text, i) => {
    context.fillStyle = i ? colors.text : colors.ink;
    context.fillText(text, start, middles[i]!);
  });
}

/** A box in the middle of its room: the heading, and the figures in columns under each other. */
function drawBox(context: CanvasRenderingContext2D, box: Pick<Box, "headings" | "cells" | "awaited">, [left, right]: [number, number], middles: number[], colors: StripColors) {
  if (box.awaited) return drawAwaited(context, box, [left, right], middles, colors);
  const { headings, cells } = box;
  const width = (text: string) => (text ? context.measureText(text).width : 0), room = right - left;
  const heading = headings.find((text) => width(text) + 2 * EDGE <= room), found = fitted(cells, room, width);
  if (!found) return;
  const start = (left + right - Math.max(found.all, heading ? width(heading) : 0)) / 2;
  context.fillStyle = colors.ink;
  if (heading) context.fillText(heading, start, middles[0]!);
  middles.slice(1).forEach((y, i) => {
    const row = found.rows[i]!, { change } = cells[i]!;
    let x = start;
    row.forEach((text, column) => {
      const wide = found.widths[column]!, isChange = column === row.length - 1 && change !== null;
      context.fillStyle = !isChange ? colors.text : change < 0 ? colors.down : colors.up;
      // Figures stand under each other by their ends.
      if (text) context.fillText(text, x + wide - width(text), y);
      if (wide) x += wide + GAP;
    });
  });
}

/** Over what runs beneath them from the right. */
function drawNames({ context, mediaSize }: Scope, names: readonly string[], margin: number, middles: readonly number[], colors: StripColors) {
  context.fillStyle = colors.background;
  context.fillRect(0, 0, margin - 2, mediaSize.height);
  context.fillStyle = colors.text;
  middles.slice(1).forEach((y, i) => context.fillText(names[i]!, LOGO, y));
}

/** What stands out has a ground of its own. */
function drawGround({ context, mediaSize }: Scope, [left, right]: [number, number], out: boolean, colors: StripColors) {
  context.fillStyle = colors.pick;
  if (out) context.fillRect(left, 0, right - left, mediaSize.height);
  context.fillStyle = colors.border;
  context.fillRect(Math.round(right), 0, 1, mediaSize.height);
}

/** In the middle, clear of the logo on both sides. */
function drawWhy({ context, mediaSize }: Scope, forms: readonly string[] | undefined, colors: StripColors) {
  const why = forms?.find((text) => context.measureText(text).width <= mediaSize.width - 2 * LOGO);
  context.fillStyle = colors.text;
  if (why) context.fillText(why, (mediaSize.width - context.measureText(why).width) / 2, mediaSize.height / 2);
}

/** `pointed` is the box under the pointer, `lit` the one that stands out, both by the period's last day. */
export function drawStrip({ context, mediaSize }: Scope, strip: Strip, x: (time: string) => number | null, colors: StripColors, { pointed = null, lit = null }: { pointed?: string | null; lit?: string | null } = {}) {
  // On a low chart the strip has gone.
  if (mediaSize.height < ROW) return;
  context.font = "11px system-ui, sans-serif";
  context.textBaseline = "middle";
  if (!strip.boxes.length) return drawWhy({ context, mediaSize }, strip.why, colors);
  const middles = rowMiddles(mediaSize.height);
  // The rows' names stay at the left, so the boxes keep clear of them.
  const margin = LOGO + Math.max(...strip.names.map((name) => context.measureText(name).width)) + 8;
  for (const box of strip.boxes) {
    const end = x(box.to), start = (box.from === null ? null : x(box.from)) ?? margin;
    if (end === null || end < margin) continue;
    if (start > mediaSize.width) break;
    const room: [number, number] = [Math.max(margin, start), Math.min(mediaSize.width, end)];
    drawGround({ context, mediaSize }, room, box.end === lit || box.end === pointed, colors);
    drawBox(context, { ...box, cells: box.end === pointed && box.official ? box.official : box.cells }, room, middles, colors);
  }
  drawNames({ context, mediaSize }, strip.names, margin, middles, colors);
}

export function makeFiguresStrip(chart: IChartApi, colors: StripColors, { fitted, strips }: { fitted: (now: Fitted) => void; strips: () => string[] }) {
  let series: ISeriesApi<"Line"> | null = null;
  let strip: Strip = { boxes: [], names: [] };
  let held: string[] = [];
  let redraw = () => {};
  let pointed: string | null = null, lit: string | null = null;
  let tell: (from: string | null, to: string | null) => void = () => {};
  const x = (time: string) => chart.timeScale().timeToCoordinate(time as Time);
  const heights = keepHeights(chart, fitted, strips, () => series?.getPane() ?? null);

  chart.subscribeCrosshairMove(({ time, paneIndex }) => {
    const inside = series !== null && time !== undefined && paneIndex === series.getPane().paneIndex();
    const box = inside ? strip.boxes.find((b) => String(time) <= b.to) : undefined, next = box?.end ?? null;
    if (next === pointed) return;
    pointed = next;
    tell(box?.after ?? null, next);
    redraw();
  });

  return {
    /** To be called when other panes have come or gone. */
    fit: heights.soon,
    /** The same at once, for a chart that has its new size already. */
    fitNow: heights.now,
    /** Calls `act` with the period under the pointer: after which day and up to which, or null twice. */
    whenPointed(act: typeof tell) { tell = act; },
    /** Has the box stand out that a day's period is in; null for none. */
    light(end: string | null) {
      lit = end === null ? null : strip.boxes.find((b) => b.end >= end)?.end ?? null;
      redraw();
    },
    /** `periods` oldest first; null takes the strip away, as for an index. */
    show(periods: readonly ShownPeriod[] | null, times: string[], unit: "Quarter" | "Year", { currency, why }: { currency?: string; why?: string[] } = {}) {
      if (!periods) {
        // The pane goes with its only series.
        if (series) chart.removeSeries(series);
        series = null;
        heights.soon();
        return;
      }
      strip = { ...stripOf(periods, times, unit, currency), why };
      if (!series) {
        series = chart.addSeries(LineSeries, { priceLineVisible: false, lastValueVisible: false }, chart.panes().length);
        held = [];
        redraw = overlay(series, (scope) => drawStrip(scope, strip, x, colors, { pointed, lit }));
        heights.soon();
      }
      // The figures come after the prices, for the same bars: then only the text is new.
      if (times.length === held.length && times.every((time, i) => time === held[i])) return redraw();
      held = times;
      series.setData(times.map((time) => ({ time: time as Time })));
    },
  };
}
