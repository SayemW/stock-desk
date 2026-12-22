// The prices at the highs and lows, written beside their bars.
import type { IChartApi, ISeriesApi, ISeriesPrimitive, Time } from "lightweight-charts";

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

export function makePriceMarks(chart: IChartApi, series: ISeriesApi<"Bar">, color: string) {
  let marks: PriceMark[] = [];
  let levels: Level[] = [];
  let redraw = () => {};

  const primitive: ISeriesPrimitive<Time> = {
    attached: ({ requestUpdate }) => (redraw = requestUpdate),
    paneViews: () => [{
      renderer: () => ({
        draw: (target) => target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.font = "10px system-ui, sans-serif";
          context.textBaseline = "middle";
          context.textAlign = "center";
          context.fillStyle = color;
          // Where the lines are on the screen, nearest the bottom first.
          const lines = levels.flatMap((level) => {
            const y = series.priceToCoordinate(level.price);
            const left = level.from === undefined ? 0 : chart.timeScale().timeToCoordinate(level.from as Time);
            const right = level.to === undefined ? mediaSize.width : chart.timeScale().timeToCoordinate(level.to as Time);
            return y === null || left === null || right === null ? [] : [{ y, left, right }];
          }).sort((a, b) => b.y - a.y);
          const taken: { left: number; right: number; top: number; bottom: number }[] = [];
          // Newest first: where two would run into each other the older one is left out.
          for (let i = marks.length - 1; i >= 0; i--) {
            const mark = marks[i]!;
            const x = chart.timeScale().timeToCoordinate(mark.time as Time);
            const at = series.priceToCoordinate(mark.price);
            if (x === null || at === null || x < 0 || x >= mediaSize.width) continue;
            let y = at + (mark.above ? -1 : 1) * (GAP + (mark.clear ? PAST : 0));
            const half = context.measureText(mark.text).width / 2 + 2;
            // A bar near an edge has its label moved inwards, to be read whole.
            const middle = Math.max(half, Math.min(mediaSize.width - half, x));
            // A label a line would cross out goes past it, taking the lines in the order it meets them.
            for (const line of mark.above ? lines : lines.toReversed()) {
              if (line.left < middle + half && line.right > middle - half && Math.abs(line.y - y) <= HEIGHT / 2) {
                y = line.y + (mark.above ? -1 : 1) * (HEIGHT / 2 + 2);
              }
            }
            const box = { left: middle - half, right: middle + half, top: y - HEIGHT / 2, bottom: y + HEIGHT / 2 };
            if (taken.some((t) => box.left < t.right && box.right > t.left && box.top < t.bottom && box.bottom > t.top)) continue;
            taken.push(box);
            context.fillText(mark.text, middle, y);
          }
          context.textAlign = "start";
        }),
      }),
    }],
  };
  series.attachPrimitive(primitive);

  return {
    /** `next` must be oldest first. */
    show(next: PriceMark[], across: Level[] = []) {
      marks = next;
      levels = across;
      redraw();
    },
  };
}
