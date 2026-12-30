// The indicators' lines: over the prices, or in panes of their own between the volume and the figures.
import { HistogramSeries, LineSeries, LineStyle, PriceScaleMode, type AutoscaleInfo, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { KINDS, labelOf, linesOf, type Indicator, type Line } from "../shared/indicators.ts";
import { el, price } from "./format.ts";
import { COLORS, swatch } from "./indicator-picker.ts";

const COLUMNS = "#b9bbc2";
/** Prices and volume come first. */
const FIRST_PANE = 2;
/** Where RSI is usually called high and low. */
const RSI_MARKS = [70, 30];

type Series = ISeriesApi<"Line"> | ISeriesApi<"Histogram">;
interface Candle { high: number; low: number; close: number }
interface Drawn { indicator: Indicator; lines: Line[]; series: Series[] }

const hasPane = ({ kind }: Indicator) => KINDS[kind].pane;

/**
 * What a line over the prices adds to their scale: nothing once it falls to zero or under, as wide
 * bands do. The scale is logarithmic, and would press the prices flat to reach there.
 */
export function overZero(own: () => AutoscaleInfo | null): AutoscaleInfo | null {
  const info = own();
  return info?.priceRange && info.priceRange.minValue > 0 ? info : null;
}

/** A series for each line, all in the pane at `place`. */
function addSeries(chart: IChartApi, { kind, color }: Indicator, lines: readonly Line[], place: number): Series[] {
  const { pane } = KINDS[kind];
  const quiet = { priceLineVisible: false, lastValueVisible: false, ...(pane ? {} : { autoscaleInfoProvider: overZero }) };
  return lines.map(({ as }): Series => {
    if (as === "columns") return chart.addSeries(HistogramSeries, { ...quiet, color: COLUMNS }, place);
    return chart.addSeries(LineSeries, {
      ...quiet, color: COLORS[color]!, lineWidth: 1, lineStyle: as === "side" ? LineStyle.Dashed : LineStyle.Solid,
      lastValueVisible: pane && as === "main", crosshairMarkerVisible: false,
    }, place);
  });
}

/** Moves a line's value at the latest bar, where it has one. */
export function moveEnd(series: Series, time: Time | string, values: readonly (number | null)[]) {
  const value = values.at(-1);
  if (value != null) series.update({ time: time as Time, value });
}

/** The pane's own scale: the chart's is logarithmic, which has no zero. RSI always shows all of 0 to 100. */
function setScale(series: Series, isRsi: boolean, color: string) {
  series.priceScale().applyOptions({ mode: PriceScaleMode.Normal, scaleMargins: { top: 0.1, bottom: 0.1 } });
  if (!isRsi) return;
  series.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }), priceFormat: { type: "price", precision: 1, minMove: 0.1 } });
  for (const at of RSI_MARKS) series.createPriceLine({ price: at, color, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: "" });
}

/** An indicator's values at a bar, for the legend. */
function describe({ indicator, lines }: Drawn, at: number): HTMLElement {
  const show = (value: number | null | undefined) => (value == null ? "—" : indicator.kind === "rsi" ? value.toFixed(1) : price(value));
  const values = lines.filter((line) => line.as !== "columns").map((line) => show(line.values[at])).join(" / ");
  const part = el("span", "", { class: "indicator" });
  part.append(swatch(indicator), `${labelOf(indicator)}  ${values}`);
  return part;
}

export function makeIndicators(chart: IChartApi, colors: { text: string }) {
  let drawn: Drawn[] = [];
  let hidden = 0;

  function draw(indicator: Indicator, lines: Line[]): Drawn {
    const kept = drawn.find((d) => d.indicator.color === indicator.color && d.indicator.kind === indicator.kind);
    if (kept) return { ...kept, indicator, lines };
    const series = addSeries(chart, indicator, lines, hasPane(indicator) ? chart.panes().length : 0);
    if (hasPane(indicator)) {
      setScale(series[0]!, indicator.kind === "rsi", colors.text);
      // New ones come last, but over the figures. A pane's own `moveTo` fails until it has been painted.
      const place = FIRST_PANE + drawn.filter((d) => hasPane(d.indicator)).length;
      for (let at = chart.panes().length - 1; at > place; at--) chart.swapPanes(at, at - 1);
    }
    return { indicator, lines, series };
  }

  return {
    /** Takes the lines off before the bars change, so that no days are left over from them. */
    clear() {
      for (const { series } of drawn) for (const one of series) one.setData([]);
    },
    /** Works everything out from all the bars, and draws it from the first that isn't hidden. */
    show(bars: readonly Candle[], times: readonly (Time | string)[], from: number, chosen: readonly Indicator[]) {
      hidden = from;
      const gone = drawn.filter((d) => !chosen.some((i) => i.color === d.indicator.color && i.kind === d.indicator.kind));
      // A pane goes with its last series.
      for (const { series } of gone) for (const one of series) chart.removeSeries(one);
      drawn = drawn.filter((d) => !gone.includes(d));
      for (const indicator of chosen) {
        const next = draw(indicator, linesOf(indicator, bars));
        drawn = [...drawn.filter((d) => d.indicator.color !== indicator.color), next];
        next.series.forEach((series, i) => {
          series.setData(next.lines[i]!.values.flatMap((value, at) => (value === null || at < hidden ? [] : [{ time: times[at] as Time, value }])));
        });
      }
    },
    /** The latest bar has moved: only the last value of each line goes with it. */
    move(bars: readonly Candle[], time: Time | string) {
      for (const one of drawn) {
        one.lines = linesOf(one.indicator, bars);
        one.series.forEach((series, i) => moveEnd(series, time, one.lines[i]!.values));
      }
    },
    /** The values at a bar, counted from the first one drawn. */
    describe: (place: number): HTMLElement[] => drawn.map((d) => describe(d, place + hidden)),
  };
}
