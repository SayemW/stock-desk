// What is written at the end of a line, in its own colour: the RS Rating, and the S&P 500's name.
import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";
import { NAMES } from "../shared/names.ts";
import type { Rating } from "../shared/strength.ts";
import { underTools } from "./chart-heights.ts";
import { overlay } from "./overlay.ts";

/** From the end of the line up to the text, and from the pane's edges. */
const CLEAR = 8;
const EDGE = 4;
/** The words before a number are small, with this much between. */
const WORDS = "600 11px system-ui, sans-serif";
const GAP = 4;
/** Room for the earnings marks along the pane's bottom. */
const FOOT = 26;

export interface End { time: string; value: number }

export interface Text { words: string; main: string }

/** The one number, over twelve months, with its name; null without one. */
export const strengthText = (rating: Rating | null): Text | null =>
  (rating?.months12 == null ? null : { words: NAMES.strength12.name, main: String(rating.months12) });

/**
 * Where the text's baseline goes: over the line's end at `y`, or else under it, or as near as there is
 * room without covering a bar. `taken` has each bar's top and bottom; the text is kept from `least` down
 * to `most`, or goes under the line's end where there is no room at all.
 */
export function clearBaseline(y: number, tall: number, taken: readonly (readonly [number, number])[], [least, most]: readonly [number, number]): number {
  const over = y - CLEAR, under = y + CLEAR + tall;
  const free = (at: number) => at - tall >= least && at <= most && taken.every(([top, bottom]) => bottom < at - tall - 1 || top > at + 2);
  if (free(over)) return over;
  for (let off = 0; off <= most; off += 4) {
    if (free(under + off)) return under + off;
    if (free(over - off)) return over - off;
  }
  return over - tall >= least ? over : under;
}

/** The tops and bottoms of the bars between two places across. */
function barsBetween(chart: IChartApi, bars: ISeriesApi<"Bar">, left: number, right: number): [number, number][] {
  const time = chart.timeScale(), from = time.coordinateToLogical(left), to = time.coordinateToLogical(right);
  const found: [number, number][] = [];
  if (from === null || to === null) return found;
  for (let i = Math.floor(from) - 1; i <= Math.ceil(to) + 1; i++) {
    const bar = bars.dataByIndex(i);
    if (!bar || !("high" in bar)) continue;
    const top = bars.priceToCoordinate(bar.high), bottom = bars.priceToCoordinate(bar.low);
    if (top !== null && bottom !== null) found.push([top, bottom]);
  }
  return found;
}

/** `ink` is asked at every drawing, as the colours can be changed. The text covers none of the `bars`, if they are given. */
export function makeEndLabel(chart: IChartApi, line: ISeriesApi<"Line">, font: string, ink: () => { color: string; background: string }, bars?: ISeriesApi<"Bar">) {
  let text: Text | null = null;
  let end: End | undefined;
  const redraw = overlay(line, ({ context, mediaSize }) => {
    const x = end && chart.timeScale().timeToCoordinate(end.time as Time);
    const y = end && line.priceToCoordinate(end.value);
    if (!text || x == null || y == null || x < 0 || x > mediaSize.width) return;
    const { color, background } = ink();
    Object.assign(context, { font, fillStyle: color, strokeStyle: background, lineWidth: 3, lineJoin: "round", textAlign: "left", textBaseline: "alphabetic" });
    const size = context.measureText(text.main);
    context.font = WORDS;
    const before = text.words ? context.measureText(text.words).width + GAP : 0;
    const width = before + size.width, left = Math.min(x - width / 2, mediaSize.width - EDGE - width);
    // Clear of the row of tools, too.
    const taken = bars ? barsBetween(chart, bars, left, left + width) : [];
    const at = clearBaseline(y, size.actualBoundingBoxAscent, taken, [Math.max(EDGE, underTools(chart)), mediaSize.height - FOOT]);
    // Over whatever else lies behind it, with an edge in the page's colour to be read by.
    const write = (part: string, from: number) => {
      context.strokeText(part, from, at);
      context.fillText(part, from, at);
    };
    if (text.words) write(text.words, left);
    context.font = font;
    write(text.main, left + before);
  }, "top");

  return {
    /** `at` is the last point of the line. */
    show(next: Text | string | null, at: End | undefined) {
      text = typeof next === "string" ? { words: "", main: next } : next;
      end = at;
      redraw();
    },
  };
}
