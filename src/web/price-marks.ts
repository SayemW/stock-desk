// The prices at the highs and lows, written beside their bars.
import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";
import { overlay, type Scope } from "./overlay.ts";

export interface PriceMark {
  time: string;
  price: number;
  text: string;
  above: boolean;
}

/** From the bar to the middle of the label. */
const GAP = 8;
const HEIGHT = 12;
/** What the chart's own markers take up beside their bar: a small shape, and text in this font past it. */
const MARKER = { height: 20, least: 12, font: "12px system-ui, sans-serif" };

export interface Box { left: number; right: number; top: number; bottom: number }

const overlap = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The label's height on the screen, past the markers it would be written over, its own bar's or a neighbour's. */
export function pastMarkers(markers: readonly Box[], above: boolean, y: number, left: number, right: number): number {
  // Each step goes further out, where another may be in the way; there are no more steps than markers.
  for (let i = 0; i < markers.length; i++) {
    const hit = markers.find((m) => overlap(m, { left, right, top: y - HEIGHT / 2, bottom: y + HEIGHT / 2 }));
    if (!hit) break;
    y = above ? hit.top - HEIGHT / 2 : hit.bottom + HEIGHT / 2;
  }
  return y;
}

function markerBox(context: CanvasRenderingContext2D, { text, above }: PriceMark, x: number, y: number): Box {
  context.font = MARKER.font;
  const half = Math.max(MARKER.least, context.measureText(text).width) / 2;
  return { left: x - half, right: x + half, top: above ? y - MARKER.height : y, bottom: above ? y : y + MARKER.height };
}

export function makePriceMarks(chart: IChartApi, series: ISeriesApi<"Bar">, color: string) {
  let marks: PriceMark[] = [];
  let written: PriceMark[] = [];
  const x = (time: string) => chart.timeScale().timeToCoordinate(time as Time);

  /** Where the chart's own markers are on the screen. */
  const markersIn = (context: CanvasRenderingContext2D, width: number): Box[] => written.flatMap((mark) => {
    const at = x(mark.time), y = series.priceToCoordinate(mark.price);
    return at === null || y === null || at < 0 || at >= width ? [] : [markerBox(context, mark, at, y)];
  });

  function paint({ context, mediaSize: { width } }: Scope) {
    const markers = markersIn(context, width);
    context.font = "10px system-ui, sans-serif";
    context.textBaseline = "middle";
    context.textAlign = "center";
    context.fillStyle = color;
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
      const y = pastMarkers(markers, mark.above, mark.above ? price - GAP : price + GAP, left, right);
      const box = { left, right, top: y - HEIGHT / 2, bottom: y + HEIGHT / 2 };
      if (taken.some((other) => overlap(box, other))) continue;
      taken.push(box);
      context.fillText(mark.text, middle, y);
    }
    context.textAlign = "start";
  }
  const redraw = overlay(series, paint);

  return {
    /** `next` must be oldest first. `others` are the chart's own markers, which the prices keep off. */
    show(next: PriceMark[], others: PriceMark[] = []) {
      written = others;
      marks = next;
      redraw();
    },
  };
}
