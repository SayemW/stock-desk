// The strength ratings at the end of the strength line: 12 months large, 3 and 6 months right under it.
import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";
import type { Rating } from "../shared/strength.ts";
import { overlay, type Scope } from "./overlay.ts";

const FONT = "system-ui, sans-serif";
const LARGE = `600 20px ${FONT}`;
const SMALL = `11px ${FONT}`;
/** From the end of the line up to the text, between its two rows, and from the pane's edge. */
const CLEAR = 8;
const ROW = 14;
const EDGE = 4;

/** The large number, and the row under it; null where there is no rating to write. */
export function strengthText(rating: Rating | null): { large: string; under: string } | null {
  if (!rating || Object.values(rating).every((value) => value === null)) return null;
  const { months12, months6, months3 } = rating;
  const part = (label: string, value: number | null) => `${label} ${value ?? "—"}`;
  return { large: `${months12 ?? "—"}`, under: `${part("3M", months3)}  ${part("6M", months6)}` };
}

/** Over whatever lies behind it, with an edge in the page's colour to be read by. */
function write(context: CanvasRenderingContext2D, text: string, x: number, y: number) {
  context.strokeText(text, x, y);
  context.fillText(text, x, y);
}

function paint({ context, mediaSize }: Scope, { large, under }: { large: string; under: string }, end: { x: number; y: number }) {
  context.font = SMALL;
  const label = context.measureText("RS 12M ").width, below = context.measureText(under).width;
  context.font = LARGE;
  const width = Math.max(below, label + context.measureText(large).width);
  const left = Math.min(end.x - width / 2, mediaSize.width - EDGE - width);
  const base = end.y - CLEAR;
  write(context, large, left + label, base - ROW);
  context.font = SMALL;
  write(context, "RS 12M", left, base - ROW);
  write(context, under, left, base);
}

export function makeStrengthLabel(chart: IChartApi, line: ISeriesApi<"Line">, color: string, background: string) {
  let text: ReturnType<typeof strengthText> = null;
  let last: { time: string; value: number } | undefined;
  const redraw = overlay(line, (scope) => {
    const x = last && chart.timeScale().timeToCoordinate(last.time as Time);
    const y = last && line.priceToCoordinate(last.value);
    if (!text || x == null || y == null || x < 0 || x > scope.mediaSize.width) return;
    Object.assign(scope.context, { fillStyle: color, strokeStyle: background, lineWidth: 3, lineJoin: "round", textAlign: "left", textBaseline: "alphabetic" });
    paint(scope, text, { x, y });
  }, "top");

  return {
    /** `end` is the last point of the line. */
    show(rating: Rating | null, end: typeof last) {
      text = strengthText(rating);
      last = end;
      redraw();
    },
  };
}
