// Results announcements, in a strip along the bottom of the price pane, clear of the bars and the
// labels that hang under them.
import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";
import { overlay, type Scope } from "./overlay.ts";

export interface EarningsMark {
  /** The bar the announcement falls in. */
  time: string;
  /** So many bars after that one, for a day that is still to come. */
  ahead?: number;
  text: string;
  /** The last day of the period it's about; "" for results that are only expected. */
  end: string;
}

/** The strip's height, in pixels. */
export const HEIGHT = 16;
/** How near its dot the pointer has to be. */
const NEAR = 7;

/** Where a mark stands across, where its label begins, if there is room for it, and from where to where both reach. */
export interface Placed { mark: EarningsMark; x: number; label: number | null; from: number; to: number }

/** The marks in view on a pane so wide, from left to right. `across` says where one stands, `measure` how wide a text is. */
function place(marks: readonly EarningsMark[], wide: number, across: (mark: EarningsMark) => number | null, measure: (text: string) => number): Placed[] {
  const placed: Placed[] = [];
  // Newest first, so that where labels would run into each other the older one gives way.
  let free = Infinity;
  for (const mark of marks.toReversed()) {
    const x = across(mark);
    // Dates panned out of view still get a coordinate; they mustn't take room from visible ones.
    if (x === null || x < 0 || x >= wide) continue;
    const width = mark.text ? measure(mark.text) : 0;
    // At the right edge the label goes before its dot instead of after it.
    const at = x + 6 + width > wide ? x - 6 - width : x + 6;
    const from = Math.min(x - 4, at - 2), to = Math.max(x + 4, at + width + 2);
    const here = to < free ? { mark, x, label: at, from, to } : { mark, x, label: null, from: x - 4, to: x + 4 };
    // No room even for the dot: it's under a newer label.
    if (here.to >= free) continue;
    placed.unshift(here);
    free = here.from;
  }
  return placed;
}

export function makeEarningsMarks(chart: IChartApi, series: ISeriesApi<"Bar">, color: string, background: string) {
  let marks: EarningsMark[] = [];
  let placed: Placed[] = [];
  let lit: (mark: EarningsMark) => boolean = () => false;

  const across = ({ time, ahead = 0 }: EarningsMark) => {
    const x = chart.timeScale().timeToCoordinate(time as Time);
    return x === null || !ahead ? x : x + ahead * chart.timeScale().options().barSpacing;
  };

  function paint({ context, mediaSize }: Scope) {
    context.font = "11px system-ui, sans-serif";
    context.textBaseline = "middle";
    const y = mediaSize.height - HEIGHT / 2;
    placed = place(marks, mediaSize.width, across, (text) => context.measureText(text).width);
    for (const { mark, x, label, from, to } of placed) {
      context.fillStyle = background;
      if (label !== null) context.fillRect(from, y - HEIGHT / 2, to - from, HEIGHT);
      context.fillStyle = context.strokeStyle = color;
      context.beginPath();
      context.arc(x, y, lit(mark) ? 4.5 : 3, 0, 2 * Math.PI);
      // A ring for what isn't out yet.
      if (mark.end) context.fill();
      else context.stroke();
      if (label !== null && mark.text) context.fillText(mark.text, label, y);
    }
  }
  const redraw = overlay(series, paint, "top");

  return {
    /** `next` must be oldest first. */
    show(next: EarningsMark[]) {
      marks = next;
      // Until these are painted there is none to point at, instead of another stock's.
      placed = [];
      redraw();
    },
    /** Those that are drawn, from left to right. */
    seen: (): readonly Placed[] => placed,
    /** The mark at a place across: the one whose dot is nearest, or whose label it is. */
    at(x: number): Placed | undefined {
      const near = placed.filter((p) => Math.abs(p.x - x) <= NEAR).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
      return near ?? placed.find((p) => x >= p.from && x <= p.to);
    },
    /** Which ones stand out. */
    light(next: (mark: EarningsMark) => boolean) {
      lit = next;
      redraw();
    },
  };
}
