// The chart's window and its lines: the prices, their averages, the S&P 500, relative strength and volume.
import { BarSeries, ColorType, createChart, HistogramSeries, LineSeries, MismatchDirection, PriceScaleMode, type AutoscaleInfo, type IChartApi, type ISeriesApi, type LineData } from "lightweight-charts";
import { nearest } from "./near.ts";
import { shares } from "../shared/volume.ts";
import { averageVolume, relativeStrength, sma, type Timeframe } from "../shared/series.ts";
import type { Bar } from "../shared/types.ts";
import { topRoom, underTools, type Fitted } from "./chart-heights.ts";
import type { ChartColors } from "./chart-colours.ts";
import { rose, makeTypeSeries, type ChartType } from "./chart-type.ts";
import { align } from "./compare.ts";
import { axisFormat, el, price } from "./format.ts";
import { moveEnd } from "./indicators.ts";

/** Moving averages by timeframe: length and colour. The ten months are about the 200 days, so they have the longer one's. */
export const AVERAGES: Record<Timeframe, [number, "short" | "long"][]> = {
  D: [[50, "short"], [200, "long"]],
  W: [[10, "short"], [40, "long"]],
  M: [[10, "long"]],
};

/** A colour as see-through as volume is, for the prices over it to stand out. */
export const paler = (color: string) => `${color}80`;

/** An average's value for the legend, in its colour; nothing where there aren't bars enough. */
export const averageText = (length: number, value: number | null | undefined, color: string) =>
  (value == null ? [] : [el("span", `${length} avg ${price(value)}  `, { style: `color:${color}` })]);

export function openChart(container: HTMLElement, colors: ChartColors): IChartApi {
  return createChart(container, {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: colors.background }, textColor: colors.text, panes: { separatorColor: colors.border } },
    grid: { vertLines: { color: colors.grid }, horzLines: { color: colors.grid } },
    // The room at the bottom is for the labels under the lows and the earnings strip.
    rightPriceScale: { borderColor: colors.border, mode: PriceScaleMode.Logarithmic, scaleMargins: { top: 0.15, bottom: 0.14 } },
    // The wheel makes bars wider from the right edge: the latest stays in view, on the next stock too.
    timeScale: { borderColor: colors.border, rightBarStaysOnScroll: true },
  });
}

/** A line with no price written at its end. */
export const QUIET = { lineWidth: 1, priceLineVisible: false, lastValueVisible: false } as const;

/**
 * The markers over and under the bars ask for the same room however low the chart is. Here it's at
 * most a twelfth of the height each, or with indicators in panes below, the bars would end up flat.
 */
export function withinHeight(info: AutoscaleInfo | null, height: number): AutoscaleInfo | null {
  if (!info?.margins) return info;
  const { above, below } = info.margins;
  return { ...info, margins: { above: Math.min(above, height / 12), below: Math.min(below, height / 12) } };
}

function addSeries(chart: IChartApi, colors: ChartColors) {
  const { up, down, ink, market, strength } = colors;
  const bars = chart.addSeries(BarSeries, { upColor: up, downColor: down, thinBars: false, priceLineVisible: false });
  bars.applyOptions({ autoscaleInfoProvider: (own: () => AutoscaleInfo | null) => withinHeight(own(), bars.getPane().getHeight()) });
  const typed = makeTypeSeries(chart, bars, colors);
  // The S&P 500 in a band along the top, on a scale of its own: its course, without squeezing the prices.
  const index = chart.addSeries(LineSeries, { ...QUIET, color: market, priceScaleId: "spx", crosshairMarkerVisible: false });
  chart.priceScale("spx").applyOptions({ mode: PriceScaleMode.Logarithmic, scaleMargins: { top: 0.09, bottom: 0.7 } });
  // Relative strength has a scale of its own, along the lower part of the price pane.
  const relative = chart.addSeries(LineSeries, { ...QUIET, color: strength, priceScaleId: "rs" });
  chart.priceScale("rs").applyOptions({ scaleMargins: { top: 0.65, bottom: 0.08 } });
  const volume = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false }, 1);
  const volumeAverage = chart.addSeries(LineSeries, { ...QUIET, color: ink }, 1);
  // The logarithmic scale is for prices only.
  volume.priceScale().applyOptions({ mode: PriceScaleMode.Normal, scaleMargins: { top: 0.1, bottom: 0 } });
  const averages = [0, 1].map(() => chart.addSeries(LineSeries, { ...QUIET, crosshairMarkerVisible: false }));
  return { bars, typed, index, relative, volume, volumeAverage, averages };
}

/** Keeps the bars and the S&P 500 clear of the tools. */
function makeRoom(chart: IChartApi, bars: ISeriesApi<"Bar">, prices: number) {
  const top = topRoom(prices, underTools(chart));
  bars.priceScale().applyOptions({ scaleMargins: { top: top.bars, bottom: 0.14 } });
  chart.priceScale("spx").applyOptions({ scaleMargins: { top: top.index, bottom: Math.min(0.7, 0.8 - top.index) } });
}

/** Which of the two averages runs through a place on the chart. */
function averageAt(chart: IChartApi, averages: readonly ISeriesApi<"Line">[], { x, y }: { x: number; y: number }) {
  const at = chart.timeScale().coordinateToLogical(x);
  const heights = at === null ? [] : averages.map((series) => {
    const value = (series.dataByIndex(at, MismatchDirection.NearestLeft) as LineData | null)?.value;
    return value === undefined ? null : series.priceToCoordinate(value);
  });
  return (["sma50", "sma200"] as const)[nearest(heights, y)] ?? null;
}

/** For when the latest of all bars has moved: the averages end where they now do. */
const moveLast = (typed: ReturnType<typeof makeTypeSeries>, volume: ISeriesApi<"Histogram">, colors: ChartColors, averages: readonly ISeriesApi<"Line">[]) => (all: readonly Bar[], timeframe: Timeframe) => {
  const bar = all.at(-1)!, before = all.at(-2), closes = all.map((b) => b.close);
  typed.move(bar, before?.close ?? null);
  volume.update({ time: bar.time, value: shares(bar.volume), color: paler(rose(bar.close, before?.close, bar.open) ? colors.up : colors.down) });
  AVERAGES[timeframe].forEach(([length], i) => moveEnd(averages[i]!, bar.time, sma(closes, length)));
};

export function makeSeries(chart: IChartApi, colors: ChartColors) {
  const { bars, typed, index, relative, volume, volumeAverage, averages } = addSeries(chart, colors);
  let average = false, room: Fitted = { prices: 0, volume: true };

  return {
    bars,
    relative,
    /** Draws the same bars another way. */
    setType: typed.show,
    index,
    /** After another colour was chosen, and before the bars are shown again. */
    recolour() {
      typed.recolour();
      relative.applyOptions({ color: colors.strength });
    },
    showVolumeAverage(on: boolean) {
      average = on;
      volumeAverage.applyOptions({ visible: on && room.volume });
    },
    /** The averages' values at a bar, counted from the first one drawn. */
    averagesAt: (place: number) => averages.map((series) => (series.dataByIndex(place) as LineData | null)?.value ?? null),
    averageAt: (at: { x: number; y: number }) => averageAt(chart, averages, at),
    /** The chart has another height. */
    fitted(now: Fitted) {
      room = now;
      makeRoom(chart, bars, now.prices);
      volume.applyOptions({ visible: now.volume });
      volumeAverage.applyOptions({ visible: average && now.volume });
    },
    /** Takes off what lies over the bars before they change, so that no days are left over from it. */
    clear() {
      typed.clear();
      index.setData([]);
    },
    move: moveLast(typed, volume, colors, averages),
    /**
     * Draws the bars but the first `hidden`, and what is worked out from all of them, with the
     * index's bars (none for no index).
     */
    show(all: Bar[], hidden: number, market: Bar[], timeframe: Timeframe, type: ChartType) {
      const shown = all.slice(hidden);
      const line = (values: (number | null)[]) => values.flatMap((value, i) => (value === null || i < hidden ? [] : [{ time: all[i]!.time, value }]));
      const closes = all.map((b) => b.close);
      bars.applyOptions({ priceFormat: axisFormat(closes.at(-1) ?? 1) });
      typed.show(shown, type, closes[hidden - 1] ?? null);
      averages.forEach((series, i) => {
        const average = AVERAGES[timeframe][i];
        series.setData(average ? line(sma(closes, average[0])) : []);
        if (average) series.applyOptions({ color: colors[average[1]] });
      });
      volume.setData(shown.map((b, i) => ({ time: b.time, value: shares(b.volume), color: rose(b.close, closes[hidden + i - 1], b.open) ? paler(colors.up) : paler(colors.down) })));
      volumeAverage.setData(line(averageVolume(all, timeframe === "D" ? 50 : 10)));
      const strength = relativeStrength(shown, market);
      relative.setData(strength);
      const against = line(align(all, market));
      index.setData(against);
      return { strengthEnd: strength.at(-1) };
    },
  };
}
