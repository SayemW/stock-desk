// The chart of prices within the day. It is one of its own, as its bars go by the minute, not the day.
import { BarSeries, HistogramSeries, LineSeries, LineStyle, PriceScaleMode, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { newYork } from "../shared/calendar.ts";
import type { Indicator } from "../shared/indicators.ts";
import type { Intraday, IntradayBar } from "../shared/intraday.ts";
import { percentChange, sma } from "../shared/series.ts";
import type { Bar } from "../shared/types.ts";
import { holdSize, pictureOf } from "./chart-picture.ts";
import { openChart, QUIET, type ChartColors } from "./chart-series.ts";
import { ChartView } from "./chart-view.ts";
import { makeTypeSeries, type ChartType } from "./chart-type.ts";
import { amount, axisFormat, el, price, signed } from "./format.ts";
import { makeIndicators } from "./indicators.ts";

const AVERAGES = [[21, "#8a5cc2"], [50, "#2456a6"]] as const;
const DAY = 86_400;

/** What the clock in New York shows, as if it were UTC: the library writes times in UTC. */
export function wallClock(bars: readonly Pick<IntradayBar, "at">[]): UTCTimestamp[] {
  // Worked out once a day: the clocks never change during a session.
  const ahead = new Map<number, number>();
  return bars.map(({ at }) => {
    const utcDay = Math.floor(at / DAY);
    let offset = ahead.get(utcDay);
    if (offset === undefined) {
      const { day, minutes } = newYork(at * 1000);
      offset = Date.parse(`${day}T00:00:00Z`) / 1000 + minutes * 60 - (at - (at % 60));
      ahead.set(utcDay, offset);
    }
    return (at + offset) as UTCTimestamp;
  });
}

/** Prices within the day, and the stock's daily bars. */
export interface Within {
  prices: Intraday;
  daily: readonly Bar[];
}

/** The official close, unless it's far from the last trade: on a split's first day it can still be on the old shares. */
function nearest(official: number | undefined, traded: number | null): number | null {
  if (official === undefined) return traded;
  return traded === null || Math.abs(official / traded - 1) < 0.2 ? official : traded;
}

/**
 * For each bar, the close of the session before its own; null where that isn't known. It's the official
 * one of the daily bars where they have it, as in the header: the last trade within the day can differ.
 */
export function closesBefore(times: readonly number[], { prices: { bars, previousClose }, daily }: Within): (number | null)[] {
  const official = new Map(daily.map((bar, i) => [bar.time, daily[i - 1]?.close]));
  let before = previousClose;
  return bars.map((_, i) => {
    const time = times[i]!, begins = !i || Math.floor(time / DAY) !== Math.floor(times[i - 1]! / DAY);
    if (begins) before = nearest(official.get(new Date(time * 1000).toISOString().slice(0, 10)), i ? bars[i - 1]!.close : previousClose);
    return before;
  });
}

/** Whether newer bars end on a later day than those held, or none were held. */
export function anotherDay(held: readonly IntradayBar[], newer: readonly IntradayBar[]): boolean {
  const last = newer.at(-1);
  const before = held.at(-1);
  return last !== undefined && (before === undefined || newYork(last.at * 1000).day > newYork(before.at * 1000).day);
}

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export class IntradayChart {
  #box = el("div", "", { class: "intraday" });
  #colors: ChartColors;
  #legend: HTMLElement;
  #chart: IChartApi;
  #view: ChartView;
  #bars: ISeriesApi<"Bar">;
  #typed: ReturnType<typeof makeTypeSeries>;
  #volume: ISeriesApi<"Histogram">;
  #averages: ISeriesApi<"Line">[];
  #indicators: ReturnType<typeof makeIndicators>;
  #closeLine: IPriceLine | null = null;
  #shown: Intraday | null = null;
  #times: UTCTimestamp[] = [];
  #before: (number | null)[] = [];

  /** Takes the place of `beside` when it's shown. */
  constructor(beside: HTMLElement, legend: HTMLElement, colors: ChartColors) {
    this.#colors = colors;
    this.#legend = legend;
    beside.after(this.#box);
    this.#chart = openChart(this.#box, colors);
    this.#view = new ChartView(this.#chart, "scrolled-within");
    // Within days, equal steps in price say more than equal percentages.
    this.#chart.applyOptions({ rightPriceScale: { mode: PriceScaleMode.Normal, scaleMargins: { top: 0.08, bottom: 0.08 } }, timeScale: { timeVisible: true, secondsVisible: false } });
    this.#bars = this.#chart.addSeries(BarSeries, { upColor: colors.up, downColor: colors.down, thinBars: false });
    this.#typed = makeTypeSeries(this.#chart, this.#bars, colors);
    this.#averages = AVERAGES.map(([, color]) => this.#chart.addSeries(LineSeries, { ...QUIET, color, crosshairMarkerVisible: false }));
    this.#volume = this.#chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false }, 1);
    this.#volume.priceScale().applyOptions({ mode: PriceScaleMode.Normal, scaleMargins: { top: 0.1, bottom: 0 } });
    this.#chart.panes()[0]!.setStretchFactor(5);
    this.#chart.panes()[1]!.setStretchFactor(1);
    this.#indicators = makeIndicators(this.#chart, colors);
    this.#chart.subscribeCrosshairMove((move) => this.#describe(move.time === undefined ? undefined : this.#times.indexOf(move.time as UTCTimestamp)));
  }

  /** The view keeps the width of its bars, and its distance from the latest one. */
  show(within: Within, type: ChartType, chosen: readonly Indicator[]) {
    const held = this.#shown, { every, bars } = within.prices;
    if (held && held.every !== every) this.#view.onto(held.bars.map((b) => b.at), bars.map((b) => b.at));
    this.#draw(within, type, chosen);
  }

  /** The same stock and minutes with newer bars. */
  update(within: Within, type: ChartType, chosen: readonly Indicator[]) {
    this.#view.grow(within.prices.bars.length - (this.#shown?.bars.length ?? 0));
    this.#draw(within, type, chosen);
  }

  hold = (on: boolean) => holdSize(this.#chart, on);
  picture = () => this.#view.aside(() => pictureOf(this.#chart, this.#colors));

  setType(type: ChartType) {
    this.#typed.show(this.#points(), type);
  }

  setIndicators(chosen: readonly Indicator[]) {
    this.#indicators.show(this.#shown?.bars ?? [], this.#times, 0, chosen);
    this.#describe();
  }

  #points = () => (this.#shown?.bars ?? []).map(({ open, high, low, close }, i) => ({ time: this.#times[i]!, open, high, low, close }));

  #draw(within: Within, type: ChartType, chosen: readonly Indicator[]) {
    const { prices } = within, { bars } = prices;
    const { up, down } = this.#colors;
    this.#view.leave();
    this.#shown = prices;
    this.#times = wallClock(bars);
    this.#before = closesBefore(this.#times, within);
    this.#typed.clear();
    this.#indicators.clear();
    this.#bars.applyOptions({ priceFormat: axisFormat(bars.at(-1)?.close ?? 1) });
    this.#bars.setData(this.#points());
    this.#volume.setData(bars.map((b, i) => ({ time: this.#times[i]!, value: b.volume, color: b.close >= (bars[i - 1]?.close ?? b.open) ? up : down })));
    const closes = bars.map((b) => b.close);
    this.#averages.forEach((series, k) => {
      series.setData(sma(closes, AVERAGES[k]![0]).flatMap((value, i) => (value === null ? [] : [{ time: this.#times[i]!, value }])));
    });
    this.setType(type);
    this.#markClose();
    this.setIndicators(chosen);
    this.#view.look(bars.length);
  }

  /** A line at the close of the session before the latest. */
  #markClose() {
    if (this.#closeLine) this.#bars.removePriceLine(this.#closeLine);
    const at = this.#before.at(-1);
    this.#closeLine = at == null ? null : this.#bars.createPriceLine({ price: at, title: "prior close", color: this.#colors.text, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true });
  }

  /** The legend for the bar at a place, or the latest. */
  #describe(place?: number) {
    const bars = this.#shown?.bars ?? [];
    const at = place === undefined || place < 0 ? bars.length - 1 : place;
    const bar = bars[at];
    if (!bar) return this.#legend.replaceChildren("No prices within the day for this stock.");
    const before = this.#before[at] ?? null;
    const change = before === null ? "" : `  ${signed(percentChange(bar.close, before))} from the close before`;
    this.#legend.replaceChildren(
      el("span", `${when.format(this.#times[at]! * 1000)} in New York  O ${price(bar.open)}  H ${price(bar.high)}  L ${price(bar.low)}  C ${price(bar.close)}${change}  Vol ${amount(bar.volume)}   `),
      ...AVERAGES.map(([length, color]) => el("span", `${length}-bar avg  `, { style: `color:${color}` })),
      ...this.#indicators.describe(at),
    );
  }
}
