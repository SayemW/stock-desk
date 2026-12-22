import { createSeriesMarkers, type IChartApi, type SeriesMarker, type Time } from "lightweight-charts";
import { INDEXES, sellingDays } from "../shared/market.ts";
import type { Intraday } from "../shared/intraday.ts";
import type { Rating } from "../shared/strength.ts";
import { aggregate, percentChange, type Timeframe } from "../shared/series.ts";
import type { Bar, Financials, History } from "../shared/types.ts";
import { makeBases } from "./bases.ts";
import { barFrom, makeMarks, sellingMarkers, splitMarkers } from "./chart-marks.ts";
import { holdSize, pictureOf } from "./chart-picture.ts";
import { AVERAGES, chartColors, makeSeries, openChart, type ChartColors } from "./chart-series.ts";
import { makeTypePicker, type ChartType } from "./chart-type.ts";
import { rearranged } from "./arrangement.ts";
import { makeCompare, type CompareSource } from "./compare.ts";
import { earliestLine, makeDrawings } from "./drawings.ts";
import { makeEarningsMarks, type EarningsMark } from "./earnings-marks.ts";
import { makeFiguresStrip } from "./figures-strip.ts";
import { makeIndicatorPicker } from "./indicator-picker.ts";
import { makeIndicators } from "./indicators.ts";
import { IntradayChart } from "./intraday-chart.ts";
import { amount, el, price, signed } from "./format.ts";
import { makePriceMarks } from "./price-marks.ts";
import { makeStrengthLabel } from "./strength-label.ts";

const VISIBLE: Record<Timeframe, number> = { D: 250, W: 156, M: 120 };
/** Bars drawn at first, ten years of days: the library takes as long as there are bars, seen or not. */
const LOADED = 2520;
/** How near the oldest drawn bar the view comes before the rest are drawn too. */
const NEAR = 100;

/** How many of the oldest bars to leave out at first, so that a stock shows at once: none from `needed` on. */
export function leftOut(bars: readonly Bar[], needed: string | null): number {
  const most = Math.max(0, bars.length - LOADED);
  const first = needed === null ? undefined : barFrom(bars, needed);
  return first ? Math.min(most, bars.indexOf(first)) : most;
}

/** A base older than the bars drawn has its marks put on the first of them, where they don't belong. */
const inView = (markers: SeriesMarker<Time>[], shown: readonly Bar[], hidden: number) =>
  hidden ? markers.filter((m) => String(m.time) > shown[0]!.time) : markers;

const indexNamed = (symbol: string) => INDEXES.find((i) => i.symbol === symbol);

interface Range { from: number; to: number }

/** Everything drawn over the chart's lines. What is attached later lies on top. */
function makeOverlays(chart: IChartApi, { bars, relative }: ReturnType<typeof makeSeries>, colors: ChartColors, toolbar: HTMLElement) {
  const markers = createSeriesMarkers(bars);
  const bases = makeBases(chart, bars, colors);
  const drawings = makeDrawings(chart, bars, toolbar);
  const earnings = makeEarningsMarks(chart, bars, colors.accent, colors.background);
  const strength = makeStrengthLabel(chart, relative, colors.strength, colors.background);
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
    // Neither line is there on the S&P 500's own chart.
    ...(hasIndex ? [
      el("span", "RS vs S&P 500  ", { style: `color:${colors.strength}` }),
      el("span", "S&P 500 (own scale)", { style: `color:${colors.market}` }),
    ] : []),
    el("div", baseText, { style: `color:${colors.base}` }),
  ];
}

/** Each announcement goes on the first bar on or after its day. */
function earningsMarks(figures: Financials | null, bars: readonly Bar[]): EarningsMark[] {
  return (figures?.quarters ?? []).flatMap((q) => {
    const bar = q.announced ? barFrom(bars, q.announced) : undefined;
    return bar ? [{ time: bar.time, text: q.epsChange === null ? "E" : `E ${q.epsEstimated ? "~" : ""}${signed(q.epsChange)}` }] : [];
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

/** What the chart is asked to show. */
interface Request {
  history: History;
  index: History | null;
  figures: Financials | null;
  timeframe: Timeframe;
}

/** Where the chart's controls and its legend go. */
interface Places {
  legend: HTMLElement;
  toolbar: HTMLElement;
  types: HTMLElement;
  indicators: HTMLElement;
}

class StockChart {
  #colors = chartColors();
  #chart: IChartApi;
  #series: ReturnType<typeof makeSeries>;
  #over: ReturnType<typeof makeOverlays>;
  #compare: ReturnType<typeof makeCompare>;
  #types: ReturnType<typeof makeTypePicker>;
  #type = (): ChartType => this.#types.now();
  #indicators: ReturnType<typeof makeIndicators>;
  #picker: ReturnType<typeof makeIndicatorPicker>;
  #chosen = () => this.#picker.now();
  #legend: HTMLElement;
  #now: Request | null = null;
  /** The bars drawn, and how many older ones are left out until they're asked for. */
  #shown: Bar[] = [];
  #hidden = 0;
  #places = new Map<string, number>();
  #about: Legend = { timeframe: "D", hasIndex: false, baseText: "" };
  #drawing = false;
  /** The view asked for, until the library has moved there. */
  #coming: Range | null = null;

  /** The chart within the day, made when it's first asked for, and whether it's the one on the screen. */
  #intraday: IntradayChart | null = null;
  #within = false;
  #place: HTMLElement;
  /** The controls that only go with days. */
  #daily: HTMLElement[];

  constructor(container: HTMLElement, { legend, toolbar, types, indicators }: Places, comparing: CompareSource) {
    this.#legend = legend;
    this.#place = container;
    this.#daily = [toolbar, comparing.box];
    this.#chart = openChart(container, this.#colors);
    this.#series = makeSeries(this.#chart, this.#colors);
    this.#over = makeOverlays(this.#chart, this.#series, this.#colors, toolbar);
    this.#types = makeTypePicker(types, () => {
      rearranged();
      if (this.#within) this.#intraday?.setType(this.#type());
      else this.#series.setType(this.#shown, this.#type());
    });
    this.#compare = makeCompare(this.#chart, comparing, () => this.#describe());
    this.#indicators = makeIndicators(this.#chart, this.#colors);
    this.#picker = makeIndicatorPicker(indicators, () => {
      rearranged();
      if (this.#within) return this.#intraday?.setIndicators(this.#chosen());
      if (this.#now) this.#redraw(this.#now);
    });
    this.#chart.subscribeCrosshairMove((move) => this.#describe(this.#places.get(move.time as string)));
    this.#chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.#reachBack());
  }

  /** What is chosen over the chart: how the prices are drawn, and the indicators. */
  get choices() {
    return { type: this.#types, indicators: this.#picker };
  }

  setStrength(symbol: string, rating: Rating | null) {
    this.#over.marks.setStrength(symbol, rating);
  }

  setNews(symbol: string, days: string[]) {
    this.#over.marks.setNews(symbol, days);
  }

  /** Figures that came after the prices. Only they are drawn; another stock's are ignored. */
  setFigures(symbol: string, figures: Financials) {
    if (this.#now?.history.symbol !== symbol) return;
    this.#now.figures = figures;
    this.#drawFigures(this.#now);
  }

  /** Prices within the day, in place of the daily chart until `show` is called. */
  showIntraday(prices: Intraday, daily: readonly Bar[]) {
    this.#setWithin(true);
    this.#intraday ??= new IntradayChart(this.#place, this.#legend, this.#colors);
    this.#intraday.show({ prices, daily }, this.#type(), this.#chosen());
  }

  /** The same with newer bars: the view stays where it is. */
  updateIntraday(prices: Intraday, daily: readonly Bar[]) {
    if (this.#within) this.#intraday?.update({ prices, daily }, this.#type(), this.#chosen());
  }

  /** Keeps the chart's size while the page is printed. */
  hold = (on: boolean) => {
    holdSize(this.#chart, on);
    this.#intraday?.hold(on);
  };

  /** What the chart shows, for paper. Its size has to be held. */
  picture(): HTMLCanvasElement {
    if (this.#within && this.#intraday) return this.#intraday.picture();
    // The view jumps about meanwhile.
    this.#drawing = true;
    const picture = pictureOf(this.#chart, this.#colors, this.#over.strip.fitNow);
    this.#drawing = false;
    return picture;
  }

  #setWithin(within: boolean) {
    this.#within = within;
    this.#place.parentElement!.classList.toggle("within", within);
    for (const control of this.#daily) control.hidden = within;
  }

  show(history: History, index: History | null, figures: Financials | null, timeframe: Timeframe) {
    this.#setWithin(false);
    this.#now = { history, index, figures, timeframe };
    const bars = aggregate(history.bars, timeframe);
    this.#hidden = leftOut(bars, earliestLine(history.symbol));
    this.#draw(this.#now, bars, { from: bars.length - VISIBLE[timeframe], to: bars.length + 10 });
  }

  /** The same stock with newer prices: the view stays where it is. Another stock's are ignored. */
  update(history: History, index: History | null) {
    if (this.#within || this.#now?.history.symbol !== history.symbol) return;
    this.#now.history = history;
    this.#now.index = index ?? this.#now.index;
    this.#redraw(this.#now);
  }

  /** Like `show`, but for the same stock up to another day: the view stays as wide, and as far from the latest bar. */
  moveTo(history: History, index: History | null, figures: Financials | null, timeframe: Timeframe) {
    const view = this.#view();
    const same = !this.#within && this.#now?.history.symbol === history.symbol && this.#now.timeframe === timeframe;
    if (!same || !view || !this.#shown.length) return this.show(history, index, figures, timeframe);
    const bars = aggregate(history.bars, timeframe), by = bars.length - this.#hidden - this.#shown.length;
    this.#now = { history, index, figures, timeframe };
    this.#hidden = leftOut(bars, earliestLine(history.symbol));
    this.#draw(this.#now, bars, { from: view.from + by, to: view.to + by });
  }

  /** Draws the bars left out so far, once the view comes near them. */
  #reachBack() {
    const view = this.#view();
    if (!this.#now || !view || !this.#hidden || this.#drawing || view.from - this.#hidden >= NEAR) return;
    this.#hidden = 0;
    this.#redraw(this.#now, view);
  }

  /** The bars in view, or about to be, counted from the first there is, drawn or not. */
  #view(): Range | null {
    if (this.#coming) return this.#coming;
    const range = this.#chart.timeScale().getVisibleLogicalRange();
    return range && { from: range.from + this.#hidden, to: range.to + this.#hidden };
  }

  #redraw(now: Request, view = this.#view()) {
    this.#draw(now, aggregate(now.history.bars, now.timeframe), view);
  }

  #draw(now: Request, bars: Bar[], view: Range | null) {
    // While the series change, the view jumps about.
    this.#drawing = true;
    this.#shown = bars.slice(this.#hidden);
    this.#places = new Map(this.#shown.map((b, i) => [b.time, i]));
    // Before the other series: days they still held from another timeframe would put their markers out.
    this.#compare.clear();
    this.#indicators.clear();
    this.#series.clear();
    this.#drawFigures(now);
    this.#drawPrices(now, bars);
    if (view) this.#look(view);
    this.#compare.show(now.history.symbol, this.#shown, now.timeframe);
    this.#indicators.show(bars, bars.map((b) => b.time), this.#hidden, this.#chosen());
    this.#over.strip.fit();
    this.#drawing = false;
    this.#describe();
  }

  /** Moves the view. The library does so on the next frame, and until then tells where it was before. */
  #look(view: Range) {
    this.#coming = view;
    this.#chart.timeScale().setVisibleLogicalRange({ from: view.from - this.#hidden, to: view.to - this.#hidden });
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.#coming !== view) return;
      this.#coming = null;
      this.#reachBack();
    }));
  }

  /** The strip under the chart, and the announcements. */
  #drawFigures({ history, figures, timeframe }: Request) {
    const { periods, unit } = stripFigures(figures, timeframe);
    this.#over.strip.show(indexNamed(history.symbol) ? null : periods, [...this.#places.keys()], unit);
    this.#over.earnings.show(earningsMarks(figures, this.#shown));
  }

  #drawPrices({ history, index, timeframe }: Request, bars: Bar[]) {
    const { symbol } = history;
    const market = indexNamed(symbol);
    // Against itself the S&P 500 would be a flat line.
    const against = index && symbol !== index.symbol ? aggregate(index.bars, timeframe) : [];
    const { strengthEnd, hasIndex } = this.#series.show(bars, this.#hidden, against, timeframe);
    this.#series.setType(this.#shown, this.#type());
    this.#over.drawings.show(symbol, [...this.#places.keys()]);
    // Bases and buy points are for stocks.
    const found = this.#over.bases.show(market ? [] : history.bars, this.#shown, timeframe);
    const selling = market?.volume && timeframe === "D" ? sellingDays(history.bars) : [];
    this.#over.marks.show({
      symbol, bars, hidden: this.#hidden, timeframe, strengthEnd, levels: found.levels,
      firstDay: firstTrade(history),
      markers: [
        ...inView(found.markers, this.#shown, this.#hidden),
        ...sellingMarkers(selling, this.#colors.down),
        ...splitMarkers(history.splits, bars, this.#colors.text),
      ],
    });
    this.#about = { timeframe, hasIndex, baseText: found.text };
  }

  /** Writes the legend for the bar at a place, or the latest. */
  #describe(at = this.#shown.length - 1) {
    // Changing a series moves the crosshair, when the bars and what is compared don't match yet.
    if (this.#drawing || this.#within) return;
    const bar = this.#shown[at];
    this.#legend.replaceChildren(...(bar ? [...legendOf(bar, this.#shown[at - 1], this.#about, this.#colors), ...this.#indicators.describe(at), ...this.#compare.describe()] : []));
  }
}

export const makeChart = (container: HTMLElement, places: Places, comparing: CompareSource) => new StockChart(container, places, comparing);
