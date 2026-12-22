// What is written at the end of a line, in its own colour: the strength's number, and the S&P 500's name.
import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";
import type { Rating } from "../shared/strength.ts";
import { underTools } from "./chart-heights.ts";
import { overlay } from "./overlay.ts";

/** From the end of the line up to the text, and from the pane's edges. */
const CLEAR = 8;
const EDGE = 4;

export interface End { time: string; value: number }

/** The one number: strength over twelve months. */
export const strengthText = (rating: Rating | null) => (rating?.months12 == null ? "" : String(rating.months12));

/** `ink` is asked at every drawing, as the colours can be changed. */
export function makeEndLabel(chart: IChartApi, line: ISeriesApi<"Line">, font: string, ink: () => { color: string; background: string }) {
  let text = "";
  let end: End | undefined;
  const redraw = overlay(line, ({ context, mediaSize }) => {
    const x = end && chart.timeScale().timeToCoordinate(end.time as Time);
    const y = end && line.priceToCoordinate(end.value);
    if (!text || x == null || y == null || x < 0 || x > mediaSize.width) return;
    const { color, background } = ink();
    Object.assign(context, { font, fillStyle: color, strokeStyle: background, lineWidth: 3, lineJoin: "round", textAlign: "left", textBaseline: "alphabetic" });
    const width = context.measureText(text).width;
    const left = Math.min(x - width / 2, mediaSize.width - EDGE - width);
    const { actualBoundingBoxAscent: high } = context.measureText(text);
    // Over the line's end, or under it where the row of tools is in the way.
    const base = y - CLEAR - high < underTools(chart) ? y + CLEAR + high : y - CLEAR;
    // Over whatever lies behind it, with an edge in the page's colour to be read by.
    context.strokeText(text, left, base);
    context.fillText(text, left, base);
  }, "top");

  return {
    /** `at` is the last point of the line. */
    show(next: string, at: End | undefined) {
      text = next;
      end = at;
      redraw();
    },
  };
}
