// Results announcements, in a strip along the bottom of the price pane, clear of the bars and the
// labels that hang under them.
import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";
import { overlay, type Scope } from "./overlay.ts";

export interface EarningsMark {
  /** The bar the announcement falls in. */
  time: string;
  text: string;
}

/** The strip's height, in pixels. */
const HEIGHT = 16;

export function makeEarningsMarks(chart: IChartApi, series: ISeriesApi<"Bar">, color: string, background: string) {
  let marks: EarningsMark[] = [];

  function paint({ context, mediaSize }: Scope) {
    context.font = "11px system-ui, sans-serif";
    context.textBaseline = "middle";
    const y = mediaSize.height - HEIGHT / 2;
    // Newest first, so that where labels would run into each other the older one gives way.
    let free = Infinity;
    for (const mark of marks.toReversed()) {
      const x = chart.timeScale().timeToCoordinate(mark.time as Time);
      // Dates panned out of view still get a coordinate; they mustn't take room from visible ones.
      if (x === null || x < 0 || x >= mediaSize.width) continue;
      const width = context.measureText(mark.text).width;
      // At the right edge the label goes before its dot instead of after it.
      const at = x + 6 + width > mediaSize.width ? x - 6 - width : x + 6;
      const from = Math.min(x - 4, at - 2), to = Math.max(x + 4, at + width + 2);
      const fits = to < free;
      // No room even for the dot: it's under a newer label.
      if (!fits && x + 4 >= free) continue;
      context.fillStyle = background;
      if (fits) context.fillRect(from, y - HEIGHT / 2, to - from, HEIGHT);
      context.fillStyle = color;
      context.beginPath();
      context.arc(x, y, 3, 0, 2 * Math.PI);
      context.fill();
      if (fits) context.fillText(mark.text, at, y);
      free = fits ? from : x - 4;
    }
  }
  const redraw = overlay(series, paint, "top");

  return {
    /** `next` must be oldest first. */
    show(next: EarningsMark[]) {
      marks = next;
      redraw();
    },
  };
}
