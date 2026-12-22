import { createSeriesMarkers, type IChartApi } from "lightweight-charts";
import { INDEXES, sellingDays } from "../shared/market.ts";
import { aggregate, percentChange, type Timeframe } from "../shared/series.ts";
import type { Bar, Financials, History } from "../shared/types.ts";
import { makeBases } from "./bases.ts";
import { barFrom, makeMarks, sellingMarkers, splitMarkers } from "./chart-marks.ts";
import { AVERAGES, chartColors, makeSeries, openChart, type ChartColors } from "./chart-series.ts";
import { makeCompare, type CompareSource } from "./compare.ts";
import { makeDrawings } from "./drawings.ts";
import { makeEarningsMarks, type EarningsMark } from "./earnings-marks.ts";
import { makeFiguresStrip } from "./figures-strip.ts";
import { amount, el, price, signed } from "./format.ts";
import { makePriceMarks } from "./price-marks.ts";

const VISIBLE: Record<Timeframe, number> = { D: 250, W: 156, M: 120 };

/** Everything drawn over the chart's lines. What is attached later lies on top. */
function makeOverlays(chart: IChartApi, { bars, relative }: ReturnType<typeof makeSeries>, colors: ChartColors, toolbar: HTMLElement) {
  const markers = createSeriesMarkers(bars);
  const strength = createSeriesMarkers(relative);
  const bases = makeBases(chart, bars, colors.base);
  const drawings = makeDrawings(chart, bars, toolbar);
  const earnings = makeEarningsMarks(chart, bars, colors.accent, colors.background);
  const prices = makePriceMarks(chart, bars, colors.text);
  const strip = makeFiguresStrip(chart, { text: colors.text, up: colors.up, down: colors.down, line: colors.border, background: colors.background });
  return { bases, drawings, earnings, strip, marks: makeMarks({ markers, strength, prices }, colors) };
}

interface Legend {
  timeframe: Timeframe;
  hasIndex: boolean;
  baseText: string;
}

/** The line over the chart: a bar's prices, what each line is, and the current base. */
function legendOf(bar: Bar, previous: Bar | undefined, { timeframe, hasIndex, baseText }: Legend, colors: ChartColors): HTMLElement[] {
  const change = previous ? percentChange(bar.close, previous.close) : null;
  const prices = `O ${price(bar.open)}  H ${price(bar.high)}  L ${price(bar.low)}  C ${price(bar.close)}`;
  return [
    el("span", `${bar.time}  ${prices}  ${signed(change)}  Vol ${amount(bar.volume)}${bar.partial ? " so far today" : ""}   `),
    ...AVERAGES[timeframe].map(([length, color]) => el("span", `${length}-bar avg  `, { style: `color:${color}` })),
    el("span", "RS vs S&P 500  ", { style: `color:${colors.strength}` }),
    ...(hasIndex ? [el("span", "S&P 500 (own scale)", { style: `color:${colors.market}` })] : []),
    el("div", baseText, { style: `color:${colors.base}` }),
  ];
}

/** Each announcement goes on the first bar on or after its day. */
function earningsMarks(figures: Financials | null, bars: readonly Bar[]): EarningsMark[] {
  return (figures?.quarters ?? []).flatMap((q) => {
    const bar = q.announced ? barFrom(bars, q.announced) : undefined;
    return bar ? [{ time: bar.time, text: q.epsChange === null ? "E" : `E ${signed(q.epsChange)}` }] : [];
  });
}

/** The first bar's day, where it's the stock's first day of trading. */
function firstTrade({ bars, firstTradeDate }: History): string {
  return firstTradeDate && bars[0]?.time === firstTradeDate ? firstTradeDate : "";
}

/** The figures under the chart: quarters, or fiscal years by month, where a quarter's have no room. */
function stripFigures(figures: Financials | null, timeframe: Timeframe) {
  return timeframe === "M" ? { periods: figures?.years ?? [], unit: "Year" } : { periods: figures?.quarters ?? [], unit: "Qtr" };
}

export function makeChart(container: HTMLElement, legend: HTMLElement, toolbar: HTMLElement, comparing: CompareSource) {
  const colors = chartColors();
  const chart = openChart(container, colors);
  const series = makeSeries(chart, colors);
  const { bases, drawings, earnings, strip, marks } = makeOverlays(chart, series, colors, toolbar);
  const compare = makeCompare(chart, comparing, () => describe());
  let shown: Bar[] = [];
  let places = new Map<string, number>();
  let about: Legend = { timeframe: "D", hasIndex: false, baseText: "" };

  /** Writes the legend for the bar at a place, or the latest. */
  function describe(at = shown.length - 1) {
    const bar = shown[at];
    legend.replaceChildren(...(bar ? [...legendOf(bar, shown[at - 1], about, colors), ...compare.describe()] : []));
  }
  chart.subscribeCrosshairMove((move) => describe(places.get(move.time as string)));

  return {
    setStrength: marks.setStrength,
    setNews: marks.setNews,
    show(history: History, index: History | null, figures: Financials | null, timeframe: Timeframe) {
      const { symbol } = history;
      const market = INDEXES.find((i) => i.symbol === symbol);
      shown = aggregate(history.bars, timeframe);
      const times = shown.map((b) => b.time);
      places = new Map(times.map((time, i) => [time, i]));
      // Before the other series: days they still held from another timeframe would put their markers out.
      compare.clear();
      series.clear();
      const { periods, unit } = stripFigures(figures, timeframe);
      strip.show(market ? null : periods, times, unit);
      // Against itself the S&P 500 would be a flat line.
      const { lastStrength, hasIndex } = series.show(shown, index && symbol !== index.symbol ? aggregate(index.bars, timeframe) : [], timeframe);
      drawings.show(symbol, times);
      // Bases and buy points are for stocks.
      const found = bases.show(market ? [] : history.bars, shown, timeframe);
      const selling = market?.volume && timeframe === "D" ? sellingDays(history.bars) : [];
      marks.show({
        symbol, bars: shown, timeframe, lastStrength, levels: found.levels,
        firstDay: firstTrade(history),
        markers: [...found.markers, ...sellingMarkers(selling, colors.down), ...splitMarkers(history.splits, shown, colors.text)],
      });
      earnings.show(earningsMarks(figures, shown));
      chart.timeScale().setVisibleLogicalRange({ from: shown.length - VISIBLE[timeframe], to: shown.length + 10 });
      compare.show(symbol, shown, timeframe);
      about = { timeframe, hasIndex, baseText: found.text };
      describe();
    },
  };
}
