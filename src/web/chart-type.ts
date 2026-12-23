// How the prices are drawn: bars, candles or a line of closes.
import { CandlestickSeries, LineSeries, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { iconButton } from "./icons.ts";
import { own } from "./keep.ts";

const TYPES = {
  bars: "Open, high, low and close as bars",
  candles: "Open, high, low and close as candles",
  closes: "A line through the closes",
} as const;
export type ChartType = keyof typeof TYPES;
export const NAMES = Object.keys(TYPES) as ChartType[];

/** What any of the types is drawn from. */
interface Candle { time: Time | string; open: number; high: number; low: number; close: number }

/** A type kept from an earlier visit; bars where there's none, or one we don't know. */
export const chartType = (kept: string | null): ChartType => NAMES.find((name) => name === kept) ?? "bars";

/** A button for each type; `changed` is called when another is chosen. The choice stays for the next visit. */
export function makeTypePicker(box: HTMLElement, changed: () => void) {
  let type = chartType(own.getItem("chart-type"));
  const buttons = NAMES.map((name) => iconButton(name, TYPES[name]));
  const press = () => buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(NAMES[i] === type)));
  function choose(next: ChartType) {
    type = next;
    own.setItem("chart-type", type);
    press();
    changed();
  }
  buttons.forEach((button, i) => { button.onclick = () => choose(NAMES[i]!); });
  box.append(...buttons);
  press();
  own.on("chart-type", (value) => choose(chartType(value)));
  return {
    now: () => type, choose,
    /** Without highs and lows there is only the line, so nothing to choose. */
    only: (line: boolean) => buttons.forEach((button, i) => {
      button.disabled = line;
      button.setAttribute("aria-pressed", String(NAMES[i] === (line ? "closes" : type)));
    }),
  };
}

/** Whether a price rose, against the close before; the first of all against its own open. */
export const rose = (close: number, before: number | null | undefined, open: number) => !(close < (before ?? open));

/** Bars in the colour of the day's change, as their volume and the change beside the price are, whatever they opened at. */
export function coloured<T extends { open: number; close: number }>(bars: readonly T[], before: number | null, { up, down }: { up: string; down: string }) {
  return bars.map((bar, i) => ({ ...bar, color: rose(bar.close, i ? bars[i - 1]!.close : before, bar.open) ? up : down }));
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
  let prior: number | null = null;

  // A candle needs an opening price: until that is known, the day is a bar with its high, low and close.
  const hidden = (bar: Candle) => ({ ...bar, color: "transparent" }), isBar = ({ open }: Candle) => drawn === "candles" && Number.isNaN(open);
  const candle = (bar: Candle) => (isBar(bar) ? { time: bar.time } : bar);
  /** The latest price is written on the scale by the series that draws it. */
  function label(last: Candle | undefined) {
    const isOne = !!last && isBar(last);
    bars.applyOptions({ lastValueVisible: drawn === "bars" || isOne });
    candles.applyOptions({ lastValueVisible: !isOne });
  }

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
    /** `before` is the close before the first bar, where it's known; left out, it's as it was. */
    show(shown: readonly Candle[], type: ChartType, before = prior) {
      clear();
      prior = before;
      drawn = type;
      label(shown.at(-1));
      bars.setData(coloured(shown, before, colors).map((bar) => (type === "bars" || isBar(bar) ? bar : hidden(bar))));
      candles.applyOptions({ visible: type === "candles" });
      line.applyOptions({ visible: type === "closes" });
      if (type === "candles") candles.setData(shown.map(candle));
      if (type === "closes") line.setData(shown.map((b) => ({ time: b.time, value: b.close })));
    },
    /** The latest bar has moved. `before` is the close before it. */
    move(bar: Candle, before: number | null) {
      const [now] = coloured([bar], before ?? prior, colors);
      bars.update(drawn === "bars" || isBar(bar) ? now! : hidden(bar));
      if (drawn === "candles") candles.update(candle(bar));
      if (drawn === "closes") line.update({ time: bar.time, value: bar.close });
    },
  };
}
