// The chart of prices within the day. It is one of its own, as its bars go by the minute, not the day.
import { makeAlertLines, type ChartAlerts } from "./alert-lines.ts";
import { BarSeries, HistogramSeries, LineSeries, PriceScaleMode, type IChartApi, type ISeriesApi, type LineData, TickMarkType, type Time, type UTCTimestamp } from "lightweight-charts";
import { newYork } from "../shared/calendar.ts";
import { timeOfDay } from "../shared/eastern.ts";
import type { Indicator } from "../shared/indicators.ts";
import { withTrades, type Intraday, type IntradayBar } from "../shared/intraday.ts";
import type { Trade } from "../shared/trades.ts";
import { closeBefore, percentChange, sma } from "../shared/series.ts";
import type { Bar } from "../shared/types.ts";
import type { OnPaper } from "./chart-picture.ts";
import type { ChartColors } from "./chart-colours.ts";
import { averageText, openChart, paler, QUIET } from "./chart-series.ts";
import { keepHeights, topRoom, underTools } from "./chart-heights.ts";
import { ChartView } from "./chart-view.ts";
import { makeTypeSeries, rose, type ChartType } from "./chart-type.ts";
import { makeUndisturbed } from "./undisturbed.ts";
import { amount, axisFormat, el, minutesOf, momentText, price, signed } from "./format.ts";
import { makeIndicators, moveEnd } from "./indicators.ts";
import type { makeRuler } from "./ruler.ts";

/** One average, of so many bars. */
const AVERAGE = 50;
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
function nearest(official: number | null | undefined, traded: number | null): number | null {
  if (official == null) return traded;
  return traded === null || Math.abs(official / traded - 1) < 0.2 ? official : traded;
}

/**
 * For each bar, the close of the session before its own; null where that isn't known. It's the official
 * one of the daily bars where they have it, as in the header: the last trade within the day can differ.
 */
export function closesBefore(times: readonly number[], { prices: { bars, previousClose }, daily }: Within): (number | null)[] {
  const official = new Map(daily.map((bar, i) => [bar.time, closeBefore(bar, daily[i - 1])]));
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

/** Along the axis, where "ET" stands once at its end. Days, months and years are left to the library. */
const tickText = (time: Time, kind: TickMarkType) => (kind >= TickMarkType.Time ? timeOfDay(minutesOf(time as number)) : null);

export class IntradayChart {
  #box = el("div", "", { class: "intraday" });
  #colors: ChartColors;
  #legend: HTMLElement;
  #chart: IChartApi;
  #view: ChartView;
  #undisturbed: ReturnType<typeof makeUndisturbed>;
  #heights: ReturnType<typeof keepHeights>;
  #bars: ISeriesApi<"Bar">;
  #typed: ReturnType<typeof makeTypeSeries>;
  #volume: ISeriesApi<"Histogram">;
  #average: ISeriesApi<"Line">;
  #indicators: ReturnType<typeof makeIndicators>;
  #alerts: ReturnType<typeof makeAlertLines>;
  #within: Within | null = null;
  #shown: Intraday | null = null;
  #times: UTCTimestamp[] = [];
  #before: (number | null)[] = [];
  /** The time under the pointer. */
  #pointed: Time | undefined;

  /** Takes the place of `beside` when it's shown. */
  constructor(beside: HTMLElement, legend: HTMLElement, colors: ChartColors, { alerts, ruler }: { alerts: ChartAlerts; ruler: ReturnType<typeof makeRuler> }) {
    this.#colors = colors;
    this.#legend = legend;
    beside.after(this.#box);
    this.#chart = openChart(this.#box, colors);
    this.#view = new ChartView(this.#chart, "scrolled-within");
    this.#undisturbed = makeUndisturbed(this.#chart);
    // Within days, equal steps in price say more than equal percentages.
    this.#chart.applyOptions({ rightPriceScale: { mode: PriceScaleMode.Normal, scaleMargins: { top: 0.08, bottom: 0.08 } }, timeScale: { timeVisible: true, secondsVisible: false, tickMarkFormatter: tickText }, localization: { timeFormatter: (time: Time) => momentText(time as number) } });
    this.#box.append(el("span", "ET", { class: "zone", title: "Eastern time, as on New York's clock" }));
    this.#bars = this.#chart.addSeries(BarSeries, { upColor: colors.up, downColor: colors.down, thinBars: false, priceLineVisible: false });
    this.#typed = makeTypeSeries(this.#chart, this.#bars, colors);
    ruler.over({ chart: this.#chart, series: this.#bars, bars: () => (this.#shown?.bars ?? []).map(({ volume }, i) => ({ time: this.#times[i]!, volume })) });
    this.#alerts = makeAlertLines(this.#chart, this.#bars, { colors, alerts, busy: ruler.inHand });
    this.#average = this.#chart.addSeries(LineSeries, { ...QUIET, color: colors.short, crosshairMarkerVisible: false });
    this.#volume = this.#chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false }, 1);
    this.#volume.priceScale().applyOptions({ mode: PriceScaleMode.Normal, scaleMargins: { top: 0.1, bottom: 0 } });
    this.#heights = keepHeights(this.#chart, ({ prices, volume }) => {
      this.#bars.priceScale().applyOptions({ scaleMargins: { top: topRoom(prices, underTools(this.#chart)).bars, bottom: 0.08 } });
      this.#volume.applyOptions({ visible: volume });
    });
    this.#indicators = makeIndicators(this.#chart, colors);
    this.#chart.subscribeCrosshairMove((move) => {
      this.#pointed = move.time;
      this.#describe(this.#times.indexOf(this.#pointed as UTCTimestamp));
    });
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

  /** The stock has traded: only the last bar and the ends of the lines move, until another begins. */
  traded(trades: readonly Trade[], daily: readonly Bar[], type: ChartType, chosen: readonly Indicator[]) {
    const held = this.#shown;
    if (!held?.bars.length || trades[0]?.symbol !== held.symbol) return;
    const prices = { ...held, bars: withTrades(held.bars, held.every, trades) }, end = held.bars.length - 1;
    if (prices.bars.length > held.bars.length) return this.update({ prices, daily }, type, chosen);
    this.#shown = prices;
    this.#within = { prices, daily };
    const { open, high, low, close } = prices.bars[end]!;
    this.#typed.move({ time: this.#times[end]!, open, high, low, close }, prices.bars[end - 1]?.close ?? null);
    moveEnd(this.#average, this.#times[end]!, sma(prices.bars.slice(-AVERAGE).map((b) => b.close), AVERAGE));
    this.#indicators.move(prices.bars, this.#times[end]!);
    this.#describe(this.#times.indexOf(this.#pointed as UTCTimestamp));
  }

  /** Whether these are bars of the same stock and as many minutes. */
  isOf = ({ symbol, every }: Intraday) => this.#shown?.symbol === symbol && this.#shown.every === every;

  refreshAlerts = () => this.#alerts.refresh();
  hold = (on: boolean, by: OnPaper) => by.holdSize(this.#chart, on);
  picture = (by: OnPaper) => this.#view.aside(() => by.pictureOf(this.#chart, this.#colors, this.#heights.now));

  setType(type: ChartType) {
    this.#typed.show(this.#points(), type);
  }

  /** After another colour was chosen. */
  recolour(type: ChartType, chosen: readonly Indicator[]) {
    this.#typed.recolour();
    this.#average.applyOptions({ color: this.#colors.short });
    if (this.#within) this.#draw(this.#within, type, chosen);
  }

  setIndicators(chosen: readonly Indicator[]) {
    this.#indicators.show(this.#shown?.bars ?? [], this.#times, 0, chosen);
    this.#heights.soon();
    this.#describe();
  }

  #points = () => (this.#shown?.bars ?? []).map(({ open, high, low, close }, i) => ({ time: this.#times[i]!, open, high, low, close }));

  #draw(within: Within, type: ChartType, chosen: readonly Indicator[]) {
    this.#undisturbed(() => this.#change(within, type, chosen));
  }

  #change(within: Within, type: ChartType, chosen: readonly Indicator[]) {
    const { prices } = within, { bars } = prices;
    const { up, down } = this.#colors;
    this.#view.leave();
    this.#within = within;
    this.#shown = prices;
    this.#times = wallClock(bars);
    this.#before = closesBefore(this.#times, within);
    this.#typed.clear();
    this.#indicators.clear();
    this.#bars.applyOptions({ priceFormat: axisFormat(bars.at(-1)?.close ?? 1) });
    this.setType(type);
    this.#volume.setData(bars.map((b, i) => ({ time: this.#times[i]!, value: b.volume, color: rose(b.close, bars[i - 1]?.close, b.open) ? paler(up) : paler(down) })));
    this.#average.setData(sma(bars.map((b) => b.close), AVERAGE).flatMap((value, i) => (value === null ? [] : [{ time: this.#times[i]!, value }])));
    this.setIndicators(chosen);
    this.#alerts.show(prices.symbol);
    this.#view.look(bars.length);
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
      el("span", `${momentText(this.#times[at]!)}  O\u00a0${price(bar.open)}  H\u00a0${price(bar.high)}  L\u00a0${price(bar.low)}  C\u00a0${price(bar.close)}${change}  Vol ${amount(bar.volume)}   `),
      ...averageText(AVERAGE, (this.#average.dataByIndex(at) as LineData | null)?.value, this.#colors.short),
      ...this.#indicators.describe(at),
    );
  }
}
