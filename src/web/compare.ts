// Other stocks drawn over the chart, each scaled to meet this one at the left edge of what's in view.
import { LineSeries, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { aggregate, percentChange, type Timeframe } from "../shared/series.ts";
import type { Bar, History, SymbolInfo } from "../shared/types.ts";
import { el, signed } from "./format.ts";

const COLORS = ["#c2185b", "#00838f", "#6d4c41"];

export interface CompareSource {
  box: HTMLElement;
  load: (symbol: string) => Promise<History>;
  search: (text: string) => Promise<SymbolInfo[]>;
}

/** The other's close on each of these bars: its last one since the bar before, or null. */
export function align(bars: readonly Bar[], other: readonly Bar[]): (number | null)[] {
  let j = 0;
  return bars.map((bar, i) => {
    let close: number | null = null;
    const after = i ? bars[i - 1]!.time : "";
    for (; j < other.length && other[j]!.time <= bar.time; j++) {
      if (other[j]!.time > after && (i || other[j]!.time === bar.time)) close = other[j]!.close;
    }
    return close;
  });
}

interface Compared {
  history: History;
  series: ISeriesApi<"Line">;
  color: string;
  closes: (number | null)[];
  /** The bar the two lines meet at. */
  anchor: number | null;
}

export function makeCompare(chart: IChartApi, source: CompareSource, changed: () => void) {
  let compared: Compared[] = [];
  let shown: Bar[] = [];
  let timeframe: Timeframe = "D";
  let symbol = "";

  const input = el("input", "", { type: "search", placeholder: "Compare with…", "aria-label": "Compare with another stock or index", list: "compare-found" });
  const found = el("datalist", "", { id: "compare-found" });
  const chips = el("span");
  source.box.append(chips, input, found);

  function draw(c: Compared) {
    const from = Math.max(0, Math.ceil(chart.timeScale().getVisibleLogicalRange()?.from ?? 0));
    const at = c.closes.findIndex((close, i) => i >= from && close !== null);
    const anchor = at < 0 ? null : at;
    if (anchor === c.anchor) return false;
    c.anchor = anchor;
    // The stock itself would only be drawn over itself.
    const scale = anchor === null || c.history.symbol === symbol ? null : shown[anchor]!.close / c.closes[anchor]!;
    c.series.setData(scale === null ? [] : c.closes.flatMap((close, i) => (close === null ? [] : [{ time: shown[i]!.time as Time, value: close * scale }])));
    return true;
  }

  function prepare(c: Compared) {
    c.closes = align(shown, aggregate(c.history.bars, timeframe));
    c.anchor = null;
    c.series.setData([]);
  }

  function buttons() {
    chips.replaceChildren(...compared.map((c) => {
      const chip = el("button", `${c.history.symbol} ×`, { type: "button", style: `color:${c.color}`, title: `Stop comparing with ${c.history.symbol}` });
      chip.onclick = () => {
        chart.removeSeries(c.series);
        compared = compared.filter((other) => other !== c);
        buttons();
        changed();
      };
      return chip;
    }));
    input.hidden = compared.length >= COLORS.length;
  }

  async function add(text: string) {
    const [match] = await source.search(text);
    if (!match || match.symbol === symbol || compared.some((c) => c.history.symbol === match.symbol)) return;
    const history = await source.load(match.symbol);
    // Another may have been added while this one loaded.
    if (compared.length >= COLORS.length || compared.some((c) => c.history.symbol === match.symbol)) return;
    const color = COLORS.find((free) => compared.every((c) => c.color !== free))!;
    const series = chart.addSeries(LineSeries, { color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    const next: Compared = { history, series, color, closes: [], anchor: null };
    compared.push(next);
    prepare(next);
    draw(next);
    buttons();
    changed();
  }

  input.oninput = async () => {
    const text = input.value;
    const matches = text.trim() ? await source.search(text).catch(() => []) : [];
    if (input.value === text) found.replaceChildren(...matches.map((m) => new Option(m.name, m.symbol)));
  };
  input.onchange = () => {
    const text = input.value.trim();
    input.value = "";
    if (text) void add(text).catch((error) => (input.placeholder = (error as Error).message));
  };
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
    if (compared.map(draw).includes(true)) changed();
  });

  return {
    /** Takes the lines off before the bars change, so that no days are left over from them. */
    clear() {
      for (const c of compared) c.series.setData([]);
      shown = [];
      for (const c of compared) [c.closes, c.anchor] = [[], null];
    },
    show(next: string, bars: Bar[], by: Timeframe) {
      [symbol, shown, timeframe] = [next, bars, by];
      compared.forEach(prepare);
      compared.forEach(draw);
    },
    /** A line of the legend for each: how both have moved since they met. */
    describe(): HTMLElement[] {
      return compared.flatMap((c) => {
        const last = c.closes.findLastIndex((close) => close !== null);
        if (c.anchor === null || c.history.symbol === symbol || last < c.anchor) return [];
        const theirs = percentChange(c.closes[last]!, c.closes[c.anchor]!);
        const ours = percentChange(shown[last]!.close, shown[c.anchor]!.close);
        return [el("div", `${c.history.symbol} ${signed(theirs)} · ${symbol} ${signed(ours)} from ${shown[c.anchor]!.time} to ${shown[last]!.time}, price only`, { style: `color:${c.color}` })];
      });
    },
  };
}
