// The S&P 500's name, small over its line: near the middle where nothing is in the way, or else before its beginning, or at its end.
import type { IChartApi, ISeriesApi, SeriesType } from "lightweight-charts";
import { overlay } from "./overlay.ts";

const NAME = "S&P 500";
/** The text's height, and how far it stays from what is around it. */
const TALL = 9, CLEAR = 4;
/** What may be written over a bar: a price, and a mark. */
const OVER_BAR = 16;
/** Where it's tried, as parts of the way across what the block leaves free. */
const PLACES = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8];

/** Something in the way, from left to right and from top to bottom. */
export interface Box { left: number; right: number; top: number; bottom: number }

/** The baseline of a text between `left` and `right`, over the line, whose heights there are `line`; null where it would run into something. */
export function overLine(line: readonly number[], left: number, right: number, taken: readonly Box[]): number | null {
  const at = Math.min(...line) - CLEAR, top = at - TALL;
  const free = line.length > 0 && top >= CLEAR && taken.every((box) => box.left >= right + CLEAR || box.right <= left - CLEAR || box.top > at + 1 || box.bottom < top);
  return free ? at : null;
}

/** Where parts of the page lie over the chart. */
function covers(chart: IChartApi): Box[] {
  const area = chart.chartElement().getBoundingClientRect();
  return ["#block", "#charttools", "#legend > *"].flatMap((parts) => [...document.querySelectorAll(parts)]).flatMap((part) => {
    const box = part.getBoundingClientRect();
    return box.width ? [{ left: box.left - area.left, right: box.right - area.left, top: box.top - area.top, bottom: box.bottom - area.top }] : [];
  });
}

export function nameLine(chart: IChartApi, line: ISeriesApi<"Line">, bars: ISeriesApi<"Bar">, ink: () => { color: string; background: string }) {
  const time = chart.timeScale();
  /** What a series has between two places across, each point as its highest and lowest place on the screen. */
  function heights(series: ISeriesApi<SeriesType>, left: number, right: number): [number, number][] {
    const from = time.coordinateToLogical(left) ?? 0, to = time.coordinateToLogical(right) ?? -1;
    return Array.from({ length: Math.max(0, Math.ceil(to) - Math.floor(from) + 1) }, (_, i) => series.dataByIndex(Math.floor(from) + i)).flatMap((point) => {
      const values = point && "high" in point ? [point.high, point.low] : point && "value" in point ? [point.value, point.value] : [];
      const [top, bottom] = values.map((value) => series.priceToCoordinate(value));
      return top == null || bottom == null ? [] : [[top, bottom]];
    });
  }

  overlay(line, ({ context, mediaSize: { width } }) => {
    const { color, background } = ink();
    Object.assign(context, { font: "11px system-ui, sans-serif", fillStyle: color, strokeStyle: background, lineWidth: 3, lineJoin: "round", textAlign: "left", textBaseline: "alphabetic" });
    const wide = context.measureText(NAME).width, over = covers(chart), start = over[0] && over[0].left < CLEAR * 3 ? over[0].right : 0;
    const write = (left: number, at: number) => {
      context.strokeText(NAME, left, at);
      context.fillText(NAME, left, at);
    };
    for (const place of PLACES) {
      const left = start + (width - start) * place - wide / 2, right = left + wide;
      const taken = heights(bars, left, right).map(([top, bottom]) => ({ left, right, top: top - OVER_BAR, bottom }));
      const at = overLine(heights(line, left, right).map(([top]) => top), left, right, [...over, ...taken]);
      if (at !== null) return write(left, at);
    }
    // A young stock's line is short, with nothing before it.
    const first = line.dataByIndex(0, 1), begins = first && time.timeToCoordinate(first.time), y = first && "value" in first ? line.priceToCoordinate(first.value) : null;
    if (begins != null && y != null && begins - wide - CLEAR > start) return write(begins - wide - CLEAR, y + CLEAR);
    const last = heights(line, width - wide - CLEAR, width).map(([top]) => top);
    if (last.length) write(width - wide - CLEAR, Math.max(TALL + CLEAR, Math.min(...last) - CLEAR));
  }, "top");
}
