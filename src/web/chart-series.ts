// The chart's window and its lines: the prices, their averages, the S&P 500, relative strength and volume.
import { BarSeries, ColorType, createChart, HistogramSeries, LineSeries, PriceScaleMode, type AutoscaleInfo, type IChartApi } from "lightweight-charts";
import { relativeStrength, sma, type Timeframe } from "../shared/series.ts";
import type { Bar } from "../shared/types.ts";
import type { ChartColors } from "./chart-colours.ts";
import { rose, makeTypeSeries, type ChartType } from "./chart-type.ts";
import { align } from "./compare.ts";
import { axisFormat } from "./format.ts";

/** Moving averages by timeframe: length and colour. The ten months are about the 200 days, so they have the longer one's. */
export const AVERAGES: Record<Timeframe, [number, "short" | "long"][]> = {
  D: [[50, "short"], [200, "long"]],
  W: [[10, "short"], [40, "long"]],
  M: [[10, "long"]],
};

/** A colour as see-through as volume is, for the prices over it to stand out. */
export const paler = (color: string) => `${color}80`;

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
  chart.panes()[0]!.setStretchFactor(4);
  chart.panes()[1]!.setStretchFactor(1);
  const averages = [0, 1].map(() => chart.addSeries(LineSeries, { ...QUIET, crosshairMarkerVisible: false }));
  return { bars, typed, index, relative, volume, volumeAverage, averages };
}

export function makeSeries(chart: IChartApi, colors: ChartColors) {
  const { bars, typed, index, relative, volume, volumeAverage, averages } = addSeries(chart, colors);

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
    showVolumeAverage: (on: boolean) => volumeAverage.applyOptions({ visible: on }),
    /** Takes off what lies over the bars before they change, so that no days are left over from it. */
    clear() {
      typed.clear();
      index.setData([]);
    },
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
      volume.setData(shown.map((b, i) => ({ time: b.time, value: b.volume, color: rose(b.close, closes[hidden + i - 1], b.open) ? paler(colors.up) : paler(colors.down) })));
      volumeAverage.setData(line(sma(all.map((b) => b.volume), timeframe === "D" ? 50 : 10)));
      const strength = relativeStrength(shown, market);
      relative.setData(strength);
      const against = line(align(all, market));
      index.setData(against);
      return { strengthEnd: strength.at(-1), indexEnd: against.at(-1) };
    },
  };
}
