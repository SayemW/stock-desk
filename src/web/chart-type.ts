// How the prices are drawn: bars, candles or a line of closes.
import { CandlestickSeries, LineSeries, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { el } from "./format.ts";

const TYPES = {
  bars: ["Bars", "Open, high, low and close as bars"],
  candles: ["Candles", "Open, high, low and close as candles"],
  closes: ["Closes", "A line through the closes"],
} as const;
export type ChartType = keyof typeof TYPES;
export const NAMES = Object.keys(TYPES) as ChartType[];

/** What any of the types is drawn from. */
interface Candle { time: Time | string; open: number; high: number; low: number; close: number }

/** A type kept from an earlier visit; bars where there's none, or one we don't know. */
export const chartType = (kept: string | null): ChartType => NAMES.find((name) => name === kept) ?? "bars";

/** A button for each type; `changed` is called when another is chosen. The choice stays for the next visit. */
export function makeTypePicker(box: HTMLElement, changed: () => void) {
  let type = chartType(localStorage.getItem("chart-type"));
  const buttons = NAMES.map((name) => el("button", TYPES[name][0], { title: TYPES[name][1] }));
  const press = () => buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(NAMES[i] === type)));
  function choose(next: ChartType) {
    type = next;
    localStorage.setItem("chart-type", type);
    press();
    changed();
  }
  buttons.forEach((button, i) => { button.onclick = () => choose(NAMES[i]!); });
  box.append(...buttons);
  press();
  return { now: () => type, choose };
}

/**
 * `bars` always holds the prices: the drawings, marks and buy points hang on it, and its highs and
 * lows set the scale. For another type it's see-through, and a series of that type lies over it.
 */
export function makeTypeSeries(chart: IChartApi, bars: ISeriesApi<"Bar">, colors: { up: string; down: string; ink: string }) {
  const candleColors = ({ up, down } = colors) => ({ upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down });
  const candles = chart.addSeries(CandlestickSeries, { ...candleColors(), priceLineVisible: false, visible: false });
  const line = chart.addSeries(LineSeries, { color: colors.ink, lineWidth: 2, priceLineVisible: false, visible: false });
  let drawn: ChartType = "bars";

  /** Only a series that holds something is emptied: the library takes its time over each change. */
  function clear() {
    if (drawn === "candles") candles.setData([]);
    if (drawn === "closes") line.setData([]);
    drawn = "bars";
  }
  return {
    clear,
    /** The candles; bars have their colours from `show`. */
    recolour: () => candles.applyOptions(candleColors()),
    show(shown: readonly Candle[], type: ChartType) {
      clear();
      const own = type === "bars";
      const color = own ? { upColor: colors.up, downColor: colors.down } : { upColor: "transparent", downColor: "transparent" };
      bars.applyOptions({ ...color, lastValueVisible: own });
      candles.applyOptions({ visible: type === "candles" });
      line.applyOptions({ visible: type === "closes" });
      if (type === "candles") candles.setData([...shown]);
      if (type === "closes") line.setData(shown.map((b) => ({ time: b.time, value: b.close })));
      drawn = type;
    },
  };
}
