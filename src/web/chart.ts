import {
  BarSeries, ColorType, createChart, createSeriesMarkers, HistogramSeries, LineSeries, PriceScaleMode, type SeriesMarker, type Time,
} from "lightweight-charts";
import { INDEXES, sellingDays } from "../shared/market.ts";
import { aggregate, relativeStrength, sma, turns, type Timeframe } from "../shared/series.ts";
import type { Bar, Financials, History } from "../shared/types.ts";
import { makeBases } from "./bases.ts";
import { align, makeCompare, type CompareSource } from "./compare.ts";
import { makeDrawings } from "./drawings.ts";
import { makeFiguresStrip } from "./figures-strip.ts";
import { makeEarningsMarks } from "./earnings-marks.ts";
import { amount, el, price, signed } from "./format.ts";
import { makePriceMarks, type Level } from "./price-marks.ts";

const color = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Moving averages by timeframe: length and colour. */
const AVERAGES: Record<Timeframe, [number, string][]> = {
  D: [[21, "#8a5cc2"], [50, "#2456a6"], [200, "#9a6a2f"]],
  W: [[10, "#2456a6"], [40, "#9a6a2f"]],
  M: [[10, "#2456a6"]],
};
const VISIBLE: Record<Timeframe, number> = { D: 250, W: 156, M: 120 };
/** How many bars either side a high or low must beat to have its price written. */
const TURN: Record<Timeframe, number> = { D: 10, W: 8, M: 6 };

export function makeChart(container: HTMLElement, legend: HTMLElement, toolbar: HTMLElement, comparing: CompareSource) {
  const chart = createChart(container, {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: color("--bg") }, textColor: color("--dim"), panes: { separatorColor: color("--line") } },
    grid: { vertLines: { color: "#ecebe5" }, horzLines: { color: "#ecebe5" } },
    // The room at the bottom is for the labels under the lows and the earnings strip.
    rightPriceScale: { borderColor: color("--line"), mode: PriceScaleMode.Logarithmic, scaleMargins: { top: 0.15, bottom: 0.14 } },
    timeScale: { borderColor: color("--line") },
  });
  const up = color("--up");
  const down = color("--down");
  const bars = chart.addSeries(BarSeries, { upColor: up, downColor: down, thinBars: false });
  // The S&P 500 in a band along the top, on a scale of its own: its course, without squeezing the prices.
  const market500 = chart.addSeries(LineSeries, { color: "#a9abb3", lineWidth: 1, priceScaleId: "spx", lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
  chart.priceScale("spx").applyOptions({ mode: PriceScaleMode.Logarithmic, scaleMargins: { top: 0.02, bottom: 0.72 } });
  // Relative strength has a scale of its own, along the lower part of the price pane.
  const rs = chart.addSeries(LineSeries, { color: "#d08a00", lineWidth: 1, priceScaleId: "rs", lastValueVisible: false, priceLineVisible: false });
  chart.priceScale("rs").applyOptions({ scaleMargins: { top: 0.65, bottom: 0.08 } });
  const volume = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false }, 1);
  const volumeAverage = chart.addSeries(LineSeries, { color: color("--ink"), lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 1);
  // The logarithmic scale is for prices only.
  volume.priceScale().applyOptions({ mode: PriceScaleMode.Normal, scaleMargins: { top: 0.1, bottom: 0 } });
  chart.panes()[0]!.setStretchFactor(4);
  chart.panes()[1]!.setStretchFactor(1);
  const averages = [0, 1, 2].map(() => chart.addSeries(LineSeries, { lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }));
  const markers = createSeriesMarkers(bars);
  const strengthMark = createSeriesMarkers(rs);
  const bases = makeBases(chart, bars, "#7a7f1f");
  const drawings = makeDrawings(chart, bars, toolbar);
  const earnings = makeEarningsMarks(chart, bars, color("--accent"), color("--bg"));
  const prices = makePriceMarks(chart, bars, color("--dim"));
  const strip = makeFiguresStrip(chart, { text: color("--dim"), up, down, line: color("--line"), background: color("--bg") });
  let shown: Bar[] = [];
  let turned: { highs: number[]; lows: number[] } = { highs: [], lows: [] };
  /** The first bar's day, where it's the stock's first day of trading. */
  let firstDay = "";
  let baseText = "";
  let levels: Level[] = [];
  let news = { symbol: "", days: [] as string[] };
  let strength = { symbol: "", value: null as number | null };
  let lastRelative: string | undefined;
  let onSymbol = "";
  let others: SeriesMarker<Time>[] = [];
  const compare = makeCompare(chart, comparing, () => describe(shown.at(-1), lengths));

  /** The markers of the last drawing with the news days added, one for each bar. */
  function mark() {
    const times = new Set(
      (news.symbol === onSymbol ? news.days : []).map((day) => (shown.find((b) => b.time >= day) ?? shown.at(-1))?.time),
    );
    const headlines = [...times].flatMap((time) =>
      time ? [{ time: time as Time, position: "aboveBar" as const, shape: "circle" as const, color: "#8a5cc2", size: 0.6, text: "N" }] : [],
    );
    const all = [...others, ...headlines].sort((a, b) => String(a.time).localeCompare(String(b.time)));
    markers.setMarkers(all);
    // Prices stand clear of whatever the markers write on the same side of a bar.
    const busy = new Set(all.map((m) => `${m.position} ${String(m.time)}`));
    const at = (i: number, above: boolean, text?: string) => {
      const bar = shown[i]!;
      const value = above ? bar.high : bar.low;
      return { time: bar.time, price: value, text: text ?? price(value), above, clear: busy.has(`${above ? "aboveBar" : "belowBar"} ${bar.time}`) };
    };
    const extremes = [...turned.highs.map((i) => at(i, true)), ...turned.lows.map((i) => at(i, false))];
    extremes.sort((a, b) => a.time.localeCompare(b.time));
    // Last, so that it's drawn first and wins over a price it would run into.
    prices.show(firstDay ? [...extremes, at(0, false, `first trade ${firstDay}`)] : extremes, levels);
  }

  /** The 12-month strength rating, at the end of its line. */
  function rate() {
    const value = strength.symbol === onSymbol ? strength.value : null;
    strengthMark.setMarkers(value === null || !lastRelative ? [] : [
      { time: lastRelative as Time, position: "aboveBar", shape: "circle", size: 0, color: "#d08a00", text: `RS ${value}` },
    ]);
  }

  function describe(bar: Bar | undefined, lengths: [number, string][]) {
    if (!bar) return legend.replaceChildren();
    const i = shown.indexOf(bar);
    const previous = shown[i - 1];
    const change = previous ? ((bar.close - previous.close) / previous.close) * 100 : null;
    legend.replaceChildren(
      el("span", `${bar.time}  O ${price(bar.open)}  H ${price(bar.high)}  L ${price(bar.low)}  C ${price(bar.close)}  ${signed(change)}  Vol ${amount(bar.volume)}${bar.partial ? " so far today" : ""}   `),
      ...lengths.map(([length, c]) => el("span", `${length}-bar avg  `, { style: `color:${c}` })),
      el("span", "RS vs S&P 500  ", { style: "color:#d08a00" }),
      ...(market500.data().length ? [el("span", "S&P 500 (own scale)", { style: "color:#a9abb3" })] : []),
      el("div", baseText, { style: "color:#7a7f1f" }),
      ...compare.describe(),
    );
  }

  let lengths = AVERAGES.D;
  chart.subscribeCrosshairMove((move) => {
    const time = move.time as string | undefined;
    describe(time ? shown.find((b) => b.time === time) : shown.at(-1), lengths);
  });

  return {
    setStrength(symbol: string, value: number | null) {
      strength = { symbol, value };
      rate();
    },
    /** Days to mark with "N". Leaves the chart where it's scrolled to. */
    setNews(symbol: string, days: string[]) {
      news = { symbol, days };
      mark();
    },
    show(history: History, index: History | null, figures: Financials | null, timeframe: Timeframe) {
      shown = aggregate(history.bars, timeframe);
      turned = turns(shown, TURN[timeframe]);
      firstDay = history.bars[0] && history.bars[0].time === history.firstTradeDate ? history.firstTradeDate : "";
      lengths = AVERAGES[timeframe];
      const closes = shown.map((b) => b.close);
      compare.clear();
      market500.setData([]);
      // Before the other series: days it still held from another timeframe would put their markers out.
      // A month is too narrow for a quarter's figures, so there it's fiscal years.
      const periods = timeframe === "M" ? figures?.years : figures?.quarters;
      const market = INDEXES.find((i) => i.symbol === history.symbol);
      strip.show(market ? null : periods ?? [], shown.map((b) => b.time), timeframe === "M" ? "Year" : "Qtr");
      const line = (values: (number | null)[]) => values.flatMap((value, i) => (value === null ? [] : [{ time: shown[i]!.time, value }]));
      bars.setData(shown);
      drawings.show(history.symbol, shown.map((b) => b.time));
      averages.forEach((series, i) => {
        const average = lengths[i];
        series.setData(average ? line(sma(closes, average[0])) : []);
        if (average) series.applyOptions({ color: average[1] });
      });
      volume.setData(shown.map((b, i) => ({ time: b.time, value: b.volume, color: b.close >= (shown[i - 1]?.close ?? b.open) ? up : down })));
      volumeAverage.setData(line(sma(shown.map((b) => b.volume), timeframe === "D" ? 50 : 10)));
      // Against itself the S&P 500 would be a flat line.
      const other = index && history.symbol !== index.symbol ? aggregate(index.bars, timeframe) : [];
      const relative = relativeStrength(shown, other);
      rs.setData(relative);
      lastRelative = relative.at(-1)?.time;
      market500.setData(line(align(shown, other)));
      // Bases and buy points are for stocks.
      const found = bases.show(market ? [] : history.bars, shown, timeframe);
      const selling = market?.volume && timeframe === "D" ? sellingDays(history.bars) : [];
      baseText = found.text;
      levels = found.levels;
      onSymbol = history.symbol;
      others = [
        ...found.markers,
        ...selling.map((day) => ({ time: day as Time, position: "aboveBar" as const, shape: "arrowDown" as const, color: down, size: 0.8 })),
        ...history.splits.flatMap((s) => {
          const bar = shown.find((b) => b.time >= s.date);
          if (!bar) return [];
          const text = s.ratio >= 1 ? `${+s.ratio.toFixed(2)}:1` : `1:${+(1 / s.ratio).toFixed(2)}`;
          return [{ time: bar.time as Time, position: "aboveBar" as const, shape: "square" as const, color: color("--dim"), size: 0.6, text }];
        }),
      ];
      mark();
      rate();
      // Each announcement goes on the first bar on or after its day.
      earnings.show((figures?.quarters ?? []).flatMap((q) => {
        const bar = q.announced ? shown.find((b) => b.time >= q.announced!) : undefined;
        return bar ? [{ time: bar.time, text: q.epsChange === null ? "E" : `E ${signed(q.epsChange)}` }] : [];
      }));
      chart.timeScale().setVisibleLogicalRange({ from: shown.length - VISIBLE[timeframe], to: shown.length + 10 });
      compare.show(history.symbol, shown, timeframe);
      describe(shown.at(-1), lengths);
    },
  };
}
