import { makeAlertLines, type ChartAlerts } from "./alert-lines.ts";
import { createSeriesMarkers, type IChartApi, type SeriesMarker, type Time } from "lightweight-charts";
import { isGroup } from "../shared/industry.ts";
import { INDEXES, sellingDays } from "../shared/market.ts";
import type { Intraday } from "../shared/intraday.ts";
import type { Trade } from "../shared/trades.ts";
import { withAwaited } from "../shared/results.ts";
import { aggregate, changeOf, type Timeframe } from "../shared/series.ts";
import { hasVolume } from "../shared/volume.ts";
import type { Bar, Financials, ShownFinancials, History } from "../shared/types.ts";
import { makeBases } from "./bases.ts";
import { barFrom, makeMarks, sellingMarkers, splitMarkers } from "./chart-marks.ts";
import type { OnPaper } from "./chart-picture.ts";
import { chartColors, makeColourPicker, type ChartColors } from "./chart-colours.ts";
import { averageText, AVERAGES, makeSeries, openChart } from "./chart-series.ts";
import { ChartView } from "./chart-view.ts";
import { makeTypePicker, type ChartType } from "./chart-type.ts";
import { rearranged } from "./parts.ts";
import { makeCompare, type CompareSource } from "./compare.ts";
import { earliestLine, makeDrawings } from "./drawings.ts";
import { makeEndLabel } from "./end-label.ts";
import { nameLine } from "./line-name.ts";
import { makeEarningsCard, marksOf } from "./earnings-card.ts";
import { makeEarningsMarks } from "./earnings-marks.ts";
import { makeFiguresStrip, whyNone } from "./figures-strip.ts";
import { makeIndicatorPicker } from "./indicator-picker.ts";
import { own } from "./keep.ts";
import { makeIndicators } from "./indicators.ts";
import type { IntradayChart } from "./intraday-chart.ts";
import { amount, el, price, signed } from "./format.ts";
import { makeRuler } from "./ruler.ts";
import { makePriceMarks } from "./price-marks.ts";
import { makeUndisturbed } from "./undisturbed.ts";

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

/** Everything drawn over the chart's lines. What is attached later lies on top. */
function makeOverlays(chart: IChartApi, { bars, relative, index, fitted }: ReturnType<typeof makeSeries>, colors: ChartColors, { toolbar, place, measuring }: { toolbar: HTMLElement; place: HTMLElement; measuring: () => boolean }) {
  const markers = createSeriesMarkers(bars);
  const bases = makeBases(chart, bars, colors.base);
  const drawings = makeDrawings(chart, bars, toolbar);
  own.watch(drawings.heard);
  const strength = makeEndLabel(chart, relative, "600 20px system-ui, sans-serif", () => ({ color: colors.strength, background: colors.background }), bars);
  // The line's own colour is too faint to read.
  nameLine(chart, index, bars, () => ({ color: colors.text, background: colors.background }));
  const prices = makePriceMarks(chart, bars, colors.text);
  const strip = makeFiguresStrip(chart, colors, fitted);
  const earnings = makeEarningsCard({ chart, place, strip, busy: () => drawings.inHand() || measuring(), marks: makeEarningsMarks(chart, bars, colors.text, colors.background) });
  return { bases, drawings, earnings, strip, marks: makeMarks({ markers, strength, prices }, colors) };
}

/** The line over the chart: a bar's prices, and what each line is. */
function legendOf(bar: Bar, previous: Bar | undefined, averages: readonly HTMLElement[]): HTMLElement[] {
  const prices = `O\u00a0${Number.isNaN(bar.open) ? "—" : price(bar.open)}  H\u00a0${price(bar.high)}  L\u00a0${price(bar.low)}  C\u00a0${price(bar.close)}`;
  return [
    el("span", `${bar.time}  ${prices}  ${signed(changeOf(bar, previous))}  Vol ${hasVolume(bar) ? amount(bar.volume) : "not known"}${bar.partial ? " so far today" : ""}   `),
    ...averages,
  ];
}

/** The first bar's day, where it's the stock's first day of trading. */
function firstTrade({ bars, firstTradeDate }: History): string {
  return firstTradeDate && bars[0]?.time === firstTradeDate ? firstTradeDate : "";
}

/** The figures under the chart: quarters, or fiscal years by month, where a quarter's have no room. */
function stripFigures(figures: ShownFinancials | null, timeframe: Timeframe) {
  return timeframe === "M" ? { periods: figures?.years ?? [], unit: "Year" as const } : { periods: figures?.quarters ?? [], unit: "Quarter" as const };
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
  ruler: HTMLElement;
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
  /** A group's index has no highs or lows, so it is always a line. */
  #type = (): ChartType => (this.#now && isGroup(this.#now.history.symbol) ? "closes" : this.#types.now());
  #indicators: ReturnType<typeof makeIndicators>;
  #alerts: ReturnType<typeof makeAlertLines>;
  #asked: ChartAlerts;
  #picker: ReturnType<typeof makeIndicatorPicker>;
  #chosen = () => this.#picker.now();
  #legend: HTMLElement;
  #now: Request | null = null;
  #results: { symbol: string; expected: string | null; awaited: string | null } | null = null;
  /** The bars drawn, and how many older ones are left out until they're asked for. */
  #shown: Bar[] = [];
  #hidden = 0;
  #places = new Map<string, number>();
  /** The day under the pointer. */
  #pointed: string | undefined;
  #drawing = false;
  #view: ChartView;
  #undisturbed: ReturnType<typeof makeUndisturbed>;
  /** Asks for the bars from before those there are. */
  #askOlder: () => void = () => {};

  /** The chart within the day, made when it's first asked for, and whether it's the one on the screen. */
  #intraday: IntradayChart | null = null;
  #ruler: ReturnType<typeof makeRuler>;
  #within = false;
  #place: HTMLElement;
  /** The controls that only go with days. */
  #daily: HTMLElement[];

  constructor(container: HTMLElement, { legend, toolbar, ruler, types, indicators }: Places, comparing: CompareSource, alerts: ChartAlerts) {
    this.#asked = alerts;
    this.#legend = legend;
    this.#place = container;
    this.#daily = [toolbar, comparing.box];
    this.#chart = openChart(container, this.#colors);
    this.#view = new ChartView(this.#chart, "scrolled");
    this.#undisturbed = makeUndisturbed(this.#chart);
    this.#series = makeSeries(this.#chart, this.#colors);
    this.#over = makeOverlays(this.#chart, this.#series, this.#colors, { toolbar, place: container, measuring: () => this.#ruler.inHand() });
    this.#ruler = makeRuler(ruler, this.#colors);
    this.#ruler.over({ chart: this.#chart, series: this.#series.bars, bars: () => this.#shown, busy: this.#over.drawings.inHand });
    // Only one of them has the pointer.
    toolbar.addEventListener("click", this.#ruler.end);
    ruler.addEventListener("click", this.#over.drawings.drop);
    this.#alerts = makeAlertLines(this.#chart, this.#series.bars, {
      colors: this.#colors, alerts, busy: () => this.#over.drawings.inHand() || this.#ruler.inHand(), averageAt: (at) => (this.#now?.timeframe === "D" ? this.#series.averageAt(at) : null),
    });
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
    makeColourPicker(indicators, this.#colors, () => (this.#within ? "" : this.#now?.timeframe ?? "D"), () => this.#recolour());
    this.#chart.subscribeCrosshairMove((move) => {
      // While the bars change, the library says that the pointer is nowhere.
      if (this.#drawing) return;
      this.#pointed = move.time as string | undefined;
      this.#describe(this.#places.get(this.#pointed!));
    });
    this.#chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.#reachBack());
  }

  /** What is chosen over the chart: how the prices are drawn, and the indicators. */
  get choices() {
    return { type: this.#types, indicators: this.#picker };
  }

  #recolour() {
    this.#series.recolour();
    this.#intraday?.recolour(this.#type(), this.#chosen());
    if (this.#now) this.#redraw(this.#now);
  }

  /** `ask` is called when the view comes near the first of all bars, and there are older ones. */
  whenAtStart(ask: () => void) {
    this.#askOlder = ask;
  }

  setStrength(symbol: string, rating: number | null) {
    this.#over.marks.setStrength(symbol, rating);
  }

  /** The day its next results are expected, and that of the latest while their figures aren't there yet; null where there is none. */
  setResults(symbol: string, expected: string | null, awaited: string | null) {
    const had = this.#results;
    if (had?.symbol === symbol && had.expected === expected && had.awaited === awaited) return;
    this.#results = { symbol, expected, awaited };
    if (this.#now?.history.symbol === symbol && !this.#drawing) this.#showFigures(this.#now);
  }

  setNews(symbol: string, days: string[]) {
    this.#over.marks.setNews(symbol, days);
  }

  /** Figures that came after the prices. Only they are drawn; another stock's are ignored. */
  setFigures(symbol: string, figures: Financials) {
    if (this.#now?.history.symbol !== symbol) return;
    this.#now.figures = figures;
    this.#showFigures(this.#now);
  }

  /** What is only loaded once the page has opened. */
  complete = () => this.#ruler.load().catch(() => {});

  /** Prices within the day, in place of the daily chart until `show` is called. What draws them is only loaded for that. */
  showIntraday(Within: typeof IntradayChart, prices: Intraday, daily: readonly Bar[]) {
    const wasWithin = this.#within;
    this.#setWithin(true);
    this.#intraday ??= new Within(this.#place, this.#legend, this.#colors, { alerts: this.#asked, ruler: this.#ruler });
    if (!wasWithin || !this.#intraday.isOf(prices)) this.#ruler.end();
    this.#intraday.show({ prices, daily }, this.#type(), this.#chosen());
  }

  /** The same with newer bars: the view stays where it is. */
  updateIntraday(prices: Intraday, daily: readonly Bar[]) {
    if (this.#within) this.#intraday?.update({ prices, daily }, this.#type(), this.#chosen());
  }

  /** Alerts were set, moved, met or removed. */
  refreshAlerts() {
    this.#alerts.refresh();
    this.#intraday?.refreshAlerts();
  }

  /** Keeps the chart's size while the page is printed. */
  hold = (on: boolean, by: OnPaper) => {
    by.holdSize(this.#chart, on);
    this.#intraday?.hold(on, by);
  };

  /** What the chart shows, for paper. Its size has to be held. */
  picture(by: OnPaper): HTMLCanvasElement {
    if (this.#within && this.#intraday) return this.#intraday.picture(by);
    // The view jumps about meanwhile.
    this.#drawing = true;
    const picture = this.#view.aside(() => by.pictureOf(this.#chart, this.#colors, this.#over.strip.fitNow));
    this.#drawing = false;
    return picture;
  }

  #setWithin(within: boolean) {
    this.#within = within;
    if (within) this.#over.earnings.close();
    this.#place.parentElement!.classList.toggle("within", within);
    for (const control of this.#daily) control.hidden = within;
  }

  /** The view keeps the width of its bars, and its distance from the latest one. */
  show(history: History, index: History | null, figures: Financials | null, timeframe: Timeframe) {
    if (this.#within || this.#now?.history.symbol !== history.symbol || this.#now.timeframe !== timeframe) this.#ruler.end();
    this.#setWithin(false);
    const bars = aggregate(history.bars, timeframe);
    if (this.#now && this.#now.timeframe !== timeframe) this.#view.onto(this.#shown.map((b) => b.time), bars.map((b) => b.time));
    this.#now = { history, index, figures, timeframe };
    this.#types.only(isGroup(history.symbol));
    this.#hidden = leftOut(bars, earliestLine(history.symbol));
    this.#draw(this.#now, bars);
  }

  /** The same stock with newer prices: the view stays where it is. Another stock's are ignored. */
  update(history: History, index: History | null) {
    if (this.#within || this.#now?.history.symbol !== history.symbol) return;
    this.#now.history = history;
    this.#now.index = index ?? this.#now.index;
    const { timeframe } = this.#now;
    this.#view.grow(aggregate(history.bars, timeframe).length - this.#hidden - this.#shown.length);
    this.#redraw(this.#now);
  }

  /** The stock has traded: the latest bar moves, and with it the end of each line worked out from the bars. The rest follows with the next `update`. */
  traded(history: History, trades: readonly Trade[]) {
    if (this.#within) return this.#intraday?.traded(trades, history.bars, this.#type(), this.#chosen());
    if (this.#now?.history.symbol !== history.symbol) return;
    const { timeframe } = this.#now, bars = aggregate(history.bars, timeframe), latest = bars.at(-1), end = this.#shown.length - 1;
    if (!latest || latest.time !== this.#shown[end]?.time) return this.update(history, null);
    this.#now.history = history;
    this.#shown[end] = latest;
    this.#series.move(bars, timeframe);
    this.#indicators.move(bars, latest.time);
    this.#describe(this.#places.get(this.#pointed!));
  }

  /** Draws the bars left out so far, once the view comes near them, and then asks for those from before. */
  #reachBack() {
    const from = this.#chart.timeScale().getVisibleLogicalRange()?.from;
    if (!this.#now || from === undefined || this.#drawing || this.#view.coming || from >= NEAR) return;
    if (!this.#hidden) return this.#now.history.older && this.#askOlder();
    this.#hidden = 0;
    this.#redraw(this.#now);
  }

  #redraw(now: Request) {
    this.#draw(now, aggregate(now.history.bars, now.timeframe));
  }

  #draw(now: Request, bars: Bar[]) {
    // While the series change, the view jumps about.
    this.#drawing = true;
    this.#undisturbed(() => {
      try {
        this.#change(now, bars);
      } finally {
        this.#drawing = false;
      }
    });
    this.#describe(this.#places.get(this.#pointed!));
  }

  #change(now: Request, bars: Bar[]) {
    this.#view.leave();
    this.#shown = bars.slice(this.#hidden);
    this.#places = new Map(this.#shown.map((b, i) => [b.time, i]));
    // Before the other series: days they still held from another timeframe would put their markers out.
    this.#compare.clear();
    this.#indicators.clear();
    this.#series.clear();
    this.#drawFigures(now);
    this.#drawPrices(now, bars);
    this.#view.look(bars.length, () => this.#reachBack());
    this.#compare.show(now.history.symbol, this.#shown, now.timeframe);
    this.#indicators.show(bars, bars.map((b) => b.time), this.#hidden, this.#chosen());
    this.#over.strip.fit();
  }

  /** Only what the company reported. The pointer may rest on one of its marks. */
  #showFigures = (now: Request) => this.#undisturbed(() => this.#drawFigures(now));

  /** The strip under the chart, and the announcements. */
  #drawFigures({ history, figures: found, timeframe }: Request) {
    const results = this.#results?.symbol === history.symbol ? this.#results : null;
    const figures = found && { ...found, quarters: [...withAwaited(found.quarters, results?.awaited ?? null, history.bars.at(-1)?.time ?? "")] };
    const { periods, unit } = stripFigures(figures, timeframe);
    this.#over.strip.show(history.symbol.startsWith("^") ? null : periods, [...this.#places.keys()], unit, { currency: figures?.currency, why: unit === "Quarter" && figures ? whyNone(figures) : [] });
    this.#over.earnings.show(marksOf(figures, this.#shown, timeframe, results?.expected ?? null));
  }

  #drawPrices({ history, index, timeframe }: Request, bars: Bar[]) {
    const { symbol } = history;
    const market = indexNamed(symbol);
    // Against itself the S&P 500 would be a flat line.
    const against = index && symbol !== index.symbol ? aggregate(index.bars, timeframe) : [];
    this.#series.showVolumeAverage(this.#picker.has("volume"));
    const { strengthEnd } = this.#series.show(bars, this.#hidden, against, timeframe, this.#type());
    this.#over.drawings.show(symbol, [...this.#places.keys()]);
    this.#alerts.show(symbol);
    // Bases and buy points are for stocks.
    const found = this.#over.bases.show(symbol.startsWith("^") ? [] : history.bars, this.#shown, timeframe);
    const selling = this.#picker.has("selling") && market?.volume && timeframe === "D" ? sellingDays(history.bars) : [];
    this.#over.marks.show({
      symbol, bars, hidden: this.#hidden, timeframe, strengthEnd, levels: found.levels,
      firstDay: this.#picker.has("splits") ? firstTrade(history) : "",
      markers: [
        ...inView(found.markers, this.#shown, this.#hidden),
        ...sellingMarkers(selling, this.#colors.down),
        ...splitMarkers(this.#picker.has("splits") ? history.splits : [], bars, this.#colors.text),
      ],
    });
  }

  #averages(at: number): HTMLElement[] {
    const values = this.#series.averagesAt(at);
    return AVERAGES[this.#now!.timeframe].flatMap(([length, color], i) => averageText(length, values[i], this.#colors[color]));
  }

  /** Writes the legend for the bar at a place, or the latest. */
  #describe(at = this.#shown.length - 1) {
    // Changing a series moves the crosshair, when the bars and what is compared don't match yet.
    if (this.#drawing || this.#within) return;
    const bar = this.#shown[at];
    this.#legend.replaceChildren(...(bar ? [...legendOf(bar, this.#shown[at - 1], this.#averages(at)), ...this.#indicators.describe(at), ...this.#compare.describe()] : []));
  }
}

export const makeChart = (container: HTMLElement, places: Places, comparing: CompareSource, alerts: ChartAlerts) => new StockChart(container, places, comparing, alerts);
