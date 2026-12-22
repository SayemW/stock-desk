// Draws the bases on the chart: a line at each buy point, and the breakouts.
import { LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type SeriesMarker, type Time } from "lightweight-charts";
import { currentBase, findBases, PATTERNS } from "../shared/bases.ts";
import type { Timeframe } from "../shared/series.ts";
import type { Bar } from "../shared/types.ts";
import { overlay } from "./overlay.ts";
import type { Level } from "./price-marks.ts";

const DRAWN = 8;
export function makeBases(chart: IChartApi, bars: ISeriesApi<"Bar">, color: string, on = PATTERNS) {
  let lines: { price: number; from: string; to: string }[] = [];
  let buyPoint: IPriceLine | null = null;
  const x = (time: string) => chart.timeScale().timeToCoordinate(time as Time);
  // Not a series for each: the library works every series through again whenever one changes.
  const redraw = overlay(bars, ({ context }) => {
    context.fillStyle = color;
    for (const line of lines) {
      const from = x(line.from), to = x(line.to), y = bars.priceToCoordinate(line.price);
      if (from !== null && to !== null && y !== null) context.fillRect(from, Math.round(y) - 1, to - from, 2);
    }
  });

  return {
    /** Draws, and gives back the markers to add and the lines that other labels keep off. */
    show(daily: Bar[], shown: Bar[], timeframe: Timeframe): { markers: SeriesMarker<Time>[]; levels: Level[] } {
      if (buyPoint) bars.removePriceLine(buyPoint);
      buyPoint = null;
      // A month is too coarse to show a base on.
      const all = !on || timeframe === "M" ? [] : findBases(daily);
      const drawn = all.slice(-DRAWN);
      const barOn = (day: string) => shown.find((b) => b.time >= day)!.time;
      const markers: SeriesMarker<Time>[] = [];
      lines = [];
      for (const base of drawn) {
        const from = barOn(base.start);
        const to = barOn(base.end);
        if (from < to) lines.push({ price: base.pivot, from, to });
        markers.push({ time: barOn(base.lowDay), position: "belowBar", shape: "square", size: 0, color, text: `${base.type} ${base.depth.toFixed(0)}%` });
        if (base.status !== "forming") markers.push({ time: to, position: "belowBar", shape: "arrowUp", color });
      }
      const levels: Level[] = [...lines];

      redraw();
      const base = currentBase(all, daily);
      if (base) {
        levels.push({ price: base.pivot });
        buyPoint = bars.createPriceLine({ price: base.pivot, title: "buy point", color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true });
      }
      return { markers, levels };
    },
  };
}
