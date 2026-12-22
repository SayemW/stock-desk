// What is written beside the bars: highs and lows, splits, selling days, news days and the strength ratings.
import type { ISeriesMarkersPluginApi, SeriesMarker, Time } from "lightweight-charts";
import { turns, type Timeframe } from "../shared/series.ts";
import type { Bar, History } from "../shared/types.ts";
import type { Rating } from "../shared/strength.ts";
import type { ChartColors } from "./chart-colours.ts";
import { price } from "./format.ts";
import { strengthText, type End, type makeEndLabel } from "./end-label.ts";
import type { Level, makePriceMarks, PriceMark } from "./price-marks.ts";

/** How many bars either side a high or low must beat to have its price written. */
const TURN: Record<Timeframe, number> = { D: 10, W: 8, M: 6 };

/** The first bar on or after a day, found by halving: `bars` are oldest first. */
export function barFrom(bars: readonly Bar[], day: string): Bar | undefined {
  let low = 0, high = bars.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (bars[middle]!.time < day) low = middle + 1;
    else high = middle;
  }
  return bars[low];
}

export function splitMarkers(splits: History["splits"], bars: readonly Bar[], color: string): SeriesMarker<Time>[] {
  return splits.flatMap((split) => {
    const bar = barFrom(bars, split.date);
    if (!bar) return [];
    const text = split.ratio >= 1 ? `${+split.ratio.toFixed(2)}:1` : `1:${+(1 / split.ratio).toFixed(2)}`;
    return [{ time: bar.time as Time, position: "aboveBar" as const, shape: "square" as const, color, size: 0.6, text }];
  });
}

export function sellingMarkers(days: readonly string[], color: string): SeriesMarker<Time>[] {
  return days.map((day) => ({ time: day as Time, position: "aboveBar", shape: "arrowDown", color, size: 0.8 }));
}

/** An "N" on each bar with news; a day after the last bar goes on that one. */
function newsMarkers(days: readonly string[], bars: readonly Bar[], color: string): SeriesMarker<Time>[] {
  const times = new Set(days.map((day) => (barFrom(bars, day) ?? bars.at(-1))?.time));
  return [...times].flatMap((time) =>
    time ? [{ time: time as Time, position: "aboveBar" as const, shape: "circle" as const, color, size: 0.6, text: "N" }] : [],
  );
}

/** The prices at the turns, oldest first, then the first trading day. */
export function priceMarks(bars: readonly Bar[], timeframe: Timeframe, firstDay: string): PriceMark[] {
  const at = (i: number, above: boolean, text?: string): PriceMark => {
    const bar = bars[i]!;
    const value = above ? bar.high : bar.low;
    return { time: bar.time, price: value, text: text ?? price(value), above };
  };
  const { highs, lows } = turns(bars, TURN[timeframe]);
  const extremes = [...highs.map((i) => at(i, true)), ...lows.map((i) => at(i, false))];
  extremes.sort((a, b) => a.time.localeCompare(b.time));
  // Last, so that it's drawn first and wins over a price it would run into.
  return firstDay ? [...extremes, at(0, false, `first trade ${firstDay}`)] : extremes;
}

/** Where the markers are written, for the prices to keep off them. */
function markerPlaces(markers: readonly SeriesMarker<Time>[], bars: readonly Bar[]): PriceMark[] {
  return markers.flatMap((marker) => {
    const bar = barFrom(bars, String(marker.time));
    if (!bar) return [];
    const above = marker.position === "aboveBar";
    return [{ time: bar.time, price: above ? bar.high : bar.low, text: marker.text ?? "", above }];
  });
}

interface Marked {
  symbol: string;
  bars: Bar[];
  /** How many of the first bars aren't drawn, nor anything written on them. */
  hidden: number;
  timeframe: Timeframe;
  /** The first bar's day, where it's the stock's first day of trading. */
  firstDay: string;
  markers: SeriesMarker<Time>[];
  levels: Level[];
  /** The ends of the two lines. */
  strengthEnd: End | undefined;
  indexEnd: End | undefined;
}

interface Writers {
  markers: ISeriesMarkersPluginApi<Time>;
  strength: ReturnType<typeof makeEndLabel>;
  index: ReturnType<typeof makeEndLabel>;
  prices: ReturnType<typeof makePriceMarks>;
}

export function makeMarks(write: Writers, colors: ChartColors) {
  let on: Marked = { symbol: "", bars: [], hidden: 0, timeframe: "D", firstDay: "", markers: [], levels: [], strengthEnd: undefined, indexEnd: undefined };
  let news = { symbol: "", days: [] as string[] };
  let strength = { symbol: "", rating: null as Rating | null };

  function mark() {
    const headlines = newsMarkers(news.symbol === on.symbol ? news.days : [], on.bars, colors.ink);
    const first = on.bars[on.hidden]?.time ?? "";
    const all = [...on.markers, ...headlines].filter((m) => String(m.time) >= first).sort((a, b) => String(a.time).localeCompare(String(b.time)));
    write.markers.setMarkers(all);
    const prices = on.bars.length ? priceMarks(on.bars, on.timeframe, on.firstDay).filter((m) => m.time >= first) : [];
    write.prices.show(prices, on.levels, markerPlaces(all, on.bars));
  }

  const rate = () => write.strength.show(strengthText(strength.symbol === on.symbol ? strength.rating : null), on.strengthEnd);

  return {
    setStrength(symbol: string, rating: Rating | null) {
      strength = { symbol, rating };
      rate();
    },
    /** Days to mark with "N". Leaves the chart where it's scrolled to. */
    setNews(symbol: string, days: string[]) {
      news = { symbol, days };
      mark();
    },
    show(next: Marked) {
      on = next;
      mark();
      rate();
      write.index.show("S&P 500", on.indexEnd);
    },
  };
}
