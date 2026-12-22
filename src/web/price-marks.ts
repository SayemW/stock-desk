// The prices at the highs and lows, written beside their bars.
import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";
import { overlay, type Scope } from "./overlay.ts";

export interface PriceMark {
  time: string;
  price: number;
  text: string;
  above: boolean;
  /** Something else is written next to this bar, so this goes further out. */
  clear: boolean;
}

/** A level line across the chart, or between two bars; the labels keep off it. */
export interface Level {
  price: number;
  from?: string;
  to?: string;
}

/** From the bar to the middle of the label, and how much further past another label. */
const GAP = 8;
const PAST = 18;
const HEIGHT = 12;

interface Line { y: number; left: number; right: number }
interface Box { left: number; right: number; top: number; bottom: number }

const overlap = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The label's height on the screen, past any line that would cross it out. `lines` go from the bottom up. */
function clearOf(lines: Line[], above: boolean, y: number, left: number, right: number): number {
  const away = above ? -1 : 1;
  // In the order it meets them.
  for (const line of above ? lines : lines.toReversed()) {
    if (line.left < right && line.right > left && Math.abs(line.y - y) <= HEIGHT / 2) y = line.y + away * (HEIGHT / 2 + 2);
  }
  return y;
}

export function makePriceMarks(chart: IChartApi, series: ISeriesApi<"Bar">, color: string) {
  let marks: PriceMark[] = [];
  let levels: Level[] = [];
  const x = (time: string) => chart.timeScale().timeToCoordinate(time as Time);

  /** Where the lines are on the screen, nearest the bottom first. */
  const linesIn = (width: number): Line[] => levels.flatMap((level) => {
    const y = series.priceToCoordinate(level.price);
    const left = level.from === undefined ? 0 : x(level.from);
    const right = level.to === undefined ? width : x(level.to);
    return y === null || left === null || right === null ? [] : [{ y, left, right }];
  }).sort((a, b) => b.y - a.y);

  function paint({ context, mediaSize: { width } }: Scope) {
    context.font = "10px system-ui, sans-serif";
    context.textBaseline = "middle";
    context.textAlign = "center";
    context.fillStyle = color;
    const lines = linesIn(width);
    const taken: Box[] = [];
    // Newest first: where two would run into each other the older one is left out.
    for (const mark of marks.toReversed()) {
      const at = x(mark.time);
      if (at === null || at < 0 || at >= width) continue;
      const price = series.priceToCoordinate(mark.price);
      if (price === null) continue;
      const half = context.measureText(mark.text).width / 2 + 2;
      // A bar near an edge has its label moved inwards, to be read whole.
      const middle = Math.max(half, Math.min(width - half, at));
      const left = middle - half, right = middle + half;
      const away = GAP + (mark.clear ? PAST : 0);
      const y = clearOf(lines, mark.above, mark.above ? price - away : price + away, left, right);
      const box = { left, right, top: y - HEIGHT / 2, bottom: y + HEIGHT / 2 };
      if (taken.some((other) => overlap(box, other))) continue;
      taken.push(box);
      context.fillText(mark.text, middle, y);
    }
    context.textAlign = "start";
  }
  const redraw = overlay(series, paint);

  return {
    /** `next` must be oldest first. */
    show(next: PriceMark[], across: Level[] = []) {
      marks = next;
      levels = across;
      redraw();
    },
  };
}
