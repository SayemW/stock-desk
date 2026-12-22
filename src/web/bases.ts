// Draws the bases on the chart: a line at each buy point, the breakouts, and the current zones.
import { LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type SeriesMarker, type Time } from "lightweight-charts";
import { currentBase, findBases, isLight, STOP, type Base } from "../shared/bases.ts";
import type { Timeframe } from "../shared/series.ts";
import type { Bar } from "../shared/types.ts";
import { price, signed } from "./format.ts";
import { overlay } from "./overlay.ts";
import type { Level } from "./price-marks.ts";

const DRAWN = 8;

function summary(base: Base, close: number): string {
  const size = `${base.depth.toFixed(0)}% deep, ${base.weeks} weeks, stage ${base.stage}`;
  const name = base.type[0]!.toUpperCase() + base.type.slice(1);
  const distance = signed(((close - base.pivot) / base.pivot) * 100);
  if (base.status === "forming") return `${name} forming · buy point ${price(base.pivot)} (now ${distance}) · ${size}`;
  const light = base.volumeRatio !== null && isLight(base.volumeRatio) ? ", light" : "";
  const volume = base.volumeRatio === null ? "" : ` on ${base.volumeRatio.toFixed(1)}× volume${light}`;
  return `${name} broke out ${base.end}${volume} · buy point ${price(base.pivot)} (now ${distance}) · ${size}`;
}

export function makeBases(chart: IChartApi, bars: ISeriesApi<"Bar">, color: string) {
  let lines: { price: number; from: string; to: string }[] = [];
  let zones: IPriceLine[] = [];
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
    /** Draws, and gives back the markers to add and a line of text about the current base. */
    show(daily: Bar[], shown: Bar[], timeframe: Timeframe): { markers: SeriesMarker<Time>[]; levels: Level[]; text: string } {
      for (const zone of zones) bars.removePriceLine(zone);
      zones = [];
      // A month is too coarse to show a base on.
      const all = timeframe === "M" ? [] : findBases(daily);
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
      redraw();
      const levels: Level[] = [...lines];

      const base = currentBase(all, daily);
      if (!base) return { markers, levels, text: "" };
      const zone = (at: number, title: string) => {
        levels.push({ price: at });
        zones.push(bars.createPriceLine({ price: at, title, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true }));
      };
      zone(base.pivot, "buy point");
      zone(base.pivot * 1.05, "buy up to");
      // Nothing to sell before the breakout.
      if (base.status === "broken out") {
        zone(base.pivot * (1 - STOP), "cut loss");
        zone(base.pivot * 1.2, "take profit");
      }
      return { markers, levels, text: summary(base, daily.at(-1)!.close) };
    },
  };
}
