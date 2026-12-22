// Draws the bases on the chart: a line at each buy point, the breakouts, and the current zones.
import { LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type SeriesMarker, type Time } from "lightweight-charts";
import { currentBase, findBases, isLight, STOP, type Base } from "../shared/bases.ts";
import type { Timeframe } from "../shared/series.ts";
import type { Bar } from "../shared/types.ts";
import { price, signed } from "./format.ts";
import { overlay, type Scope } from "./overlay.ts";
import type { Level } from "./price-marks.ts";

const DRAWN = 8;
/** How far over the buy point it's still worth buying, and from where on to take the profit. */
const BUY_UP_TO = 1.05, PROFIT = 1.2;

/** Prices to act on, from the breakout on; without a top or a bottom it goes on to the edge. */
interface Zone { from: string; low?: number; high?: number; color: string }

/** Where to buy and, after the breakout, to take a profit and to cut a loss. */
export function zonesOf({ pivot, end, status }: Pick<Base, "pivot" | "end" | "status">, colors: { base: string; up: string; down: string }): Zone[] {
  const buy = { from: end, low: pivot, high: pivot * BUY_UP_TO, color: colors.base };
  // Nothing to sell before the breakout.
  if (status !== "broken out") return [buy];
  return [buy, { from: end, low: pivot * PROFIT, color: colors.up }, { from: end, high: pivot * (1 - STOP), color: colors.down }];
}

function summary(base: Base, close: number): string {
  const size = `${base.depth.toFixed(0)}% deep, ${base.weeks} weeks, stage ${base.stage}`;
  const name = base.type[0]!.toUpperCase() + base.type.slice(1);
  const distance = signed(((close - base.pivot) / base.pivot) * 100);
  if (base.status === "forming") return `${name} forming · buy point ${price(base.pivot)} (now ${distance}) · ${size}`;
  const light = base.volumeRatio !== null && isLight(base.volumeRatio) ? ", light" : "";
  const volume = base.volumeRatio === null ? "" : ` on ${base.volumeRatio.toFixed(1)}× volume${light}`;
  return `${name} broke out ${base.end}${volume} · buy point ${price(base.pivot)} (now ${distance}) · ${size}`;
}

/** Where a day and a price are on the screen. */
interface Places { x: (time: string) => number | null; y: (price: number) => number | null }

function shade({ context, mediaSize: { width, height } }: Scope, zones: readonly Zone[], { x, y }: Places) {
  context.globalAlpha = 0.1;
  for (const { from, low, high, color } of zones) {
    const left = x(from), top = high === undefined ? 0 : y(high), bottom = low === undefined ? height : y(low);
    if (left === null || top === null || bottom === null || top >= bottom) continue;
    context.fillStyle = color;
    context.fillRect(left, top, width - left, bottom - top);
  }
  context.globalAlpha = 1;
}

export function makeBases(chart: IChartApi, bars: ISeriesApi<"Bar">, colors: { base: string; up: string; down: string }) {
  const color = colors.base;
  let shaded: Zone[] = [];
  let lines: { price: number; from: string; to: string }[] = [];
  let zones: IPriceLine[] = [];
  const x = (time: string) => chart.timeScale().timeToCoordinate(time as Time);
  // Not a series for each: the library works every series through again whenever one changes.
  const redraw = overlay(bars, (scope) => {
    shade(scope, shaded, { x, y: (at) => bars.priceToCoordinate(at) });
    const { context } = scope;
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
      const levels: Level[] = [...lines];

      const base = currentBase(all, daily);
      shaded = base ? zonesOf({ ...base, end: barOn(base.end) }, colors) : [];
      redraw();
      if (!base) return { markers, levels, text: "" };
      const zone = (at: number, title: string) => {
        levels.push({ price: at });
        zones.push(bars.createPriceLine({ price: at, title, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true }));
      };
      zone(base.pivot, "buy point");
      zone(base.pivot * BUY_UP_TO, "buy up to");
      // Nothing to sell before the breakout.
      if (base.status === "broken out") {
        zone(base.pivot * (1 - STOP), "cut loss");
        zone(base.pivot * PROFIT, "take profit");
      }
      return { markers, levels, text: summary(base, daily.at(-1)!.close) };
    },
  };
}
