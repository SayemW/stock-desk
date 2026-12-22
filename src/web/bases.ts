// Draws the bases on the chart: a line at each buy point, the breakouts, and the current zones.
import { LineSeries, LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type SeriesMarker, type Time } from "lightweight-charts";
import { BREAKOUT_VOLUME, findBases, STOP, type Base } from "../shared/bases.ts";
import type { Timeframe } from "../shared/series.ts";
import type { Bar } from "../shared/types.ts";
import { price, signed } from "./format.ts";

const DRAWN = 8;
/** How many days after a breakout its zones stay on the chart. */
const FRESH = 40;

/** The base that can still be acted on: forming, or broken out of lately and holding. */
function current(bases: Base[], daily: Bar[]): Base | undefined {
  const base = bases.at(-1);
  if (!base || base.status === "failed") return undefined;
  if (base.status === "forming") return base;
  return daily.slice(-FRESH).some((b) => b.time === base.end) ? base : undefined;
}

function summary(base: Base, close: number): string {
  const size = `${base.depth.toFixed(0)}% deep, ${base.weeks} weeks, stage ${base.stage}`;
  const name = base.type[0]!.toUpperCase() + base.type.slice(1);
  const distance = signed(((close - base.pivot) / base.pivot) * 100);
  if (base.status === "forming") return `${name} forming · buy point ${price(base.pivot)} (now ${distance}) · ${size}`;
  const light = base.volumeRatio !== null && base.volumeRatio < BREAKOUT_VOLUME ? ", light" : "";
  const volume = base.volumeRatio === null ? "" : ` on ${base.volumeRatio.toFixed(1)}× volume${light}`;
  return `${name} broke out ${base.end}${volume} · buy point ${price(base.pivot)} (now ${distance}) · ${size}`;
}

export function makeBases(chart: IChartApi, bars: ISeriesApi<"Bar">, color: string) {
  const lines = Array.from({ length: DRAWN }, () =>
    chart.addSeries(LineSeries, { color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }),
  );
  let zones: IPriceLine[] = [];

  return {
    /** Draws, and gives back the markers to add and a line of text about the current base. */
    show(daily: Bar[], shown: Bar[], timeframe: Timeframe): { markers: SeriesMarker<Time>[]; text: string } {
      for (const zone of zones) bars.removePriceLine(zone);
      zones = [];
      // A month is too coarse to show a base on.
      const all = timeframe === "M" ? [] : findBases(daily);
      const drawn = all.slice(-DRAWN);
      const barOn = (day: string) => shown.find((b) => b.time >= day)!.time;
      const markers: SeriesMarker<Time>[] = [];
      lines.forEach((line, i) => {
        const base = drawn[i];
        if (!base) return line.setData([]);
        const from = barOn(base.start);
        const to = barOn(base.end);
        line.setData(from < to ? [{ time: from, value: base.pivot }, { time: to, value: base.pivot }] : []);
        markers.push({ time: barOn(base.lowDay), position: "belowBar", shape: "square", size: 0, color, text: `${base.type} ${base.depth.toFixed(0)}%` });
        if (base.status !== "forming") markers.push({ time: to, position: "belowBar", shape: "arrowUp", color });
      });

      const base = current(all, daily);
      if (!base) return { markers, text: "" };
      const zone = (at: number, title: string) =>
        zones.push(bars.createPriceLine({ price: at, title, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true }));
      zone(base.pivot, "buy point");
      zone(base.pivot * 1.05, "buy up to");
      // Nothing to sell before the breakout.
      if (base.status === "broken out") {
        zone(base.pivot * (1 - STOP), "cut loss");
        zone(base.pivot * 1.2, "take profit");
      }
      return { markers, text: summary(base, daily.at(-1)!.close) };
    },
  };
}
