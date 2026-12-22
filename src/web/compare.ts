// Other stocks drawn over the chart, each scaled to meet this one at the left edge of what's in view.
import { LineSeries, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { aggregate, percentChange, type Timeframe } from "../shared/series.ts";
import { BACKGROUND } from "./chart-colours.ts";
import type { Bar, History, SymbolInfo } from "../shared/types.ts";
import { makeEndLabel } from "./end-label.ts";
import { el, signed } from "./format.ts";
import { iconButton } from "./icons.ts";
import { opensUnder } from "./menu.ts";

const COLORS = ["#8800cc", "#662200", "#00838f"];
const LINE = { lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false } as const;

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
  /** Its symbol, at the end of its line. */
  name: ReturnType<typeof makeEndLabel>;
  color: string;
  closes: (number | null)[];
  /** The bar the two lines meet at. */
  anchor: number | null;
}

/** The line's points: the other's closes, scaled so that it meets the stock at the anchor. */
function points(c: Compared, shown: readonly Bar[]) {
  if (c.anchor === null) return [];
  const scale = shown[c.anchor]!.close / c.closes[c.anchor]!;
  return c.closes.flatMap((close, i) => (close === null ? [] : [{ time: shown[i]!.time as Time, value: close * scale }]));
}

/** Takes the line off the chart until it's drawn again, on bars it has these closes for. */
function empty(c: Compared, closes: (number | null)[] = []) {
  c.closes = closes;
  c.anchor = null;
  c.series.setData([]);
}

/** Scales the line to meet the stock at the first bar it can from `from` on; false if it stands as it was. */
function drawFrom(c: Compared, from: number, shown: readonly Bar[], symbol: string): boolean {
  const at = c.closes.findIndex((close, i) => i >= from && close !== null);
  const anchor = at < 0 ? null : at;
  if (anchor === c.anchor) return false;
  c.anchor = anchor;
  // The stock itself would only be drawn over itself.
  const line = c.history.symbol === symbol ? [] : points(c, shown);
  c.series.setData(line);
  const last = line.at(-1);
  c.name.show(c.history.symbol, last && { time: String(last.time), value: last.value });
  return true;
}

/** How both have moved since they met, for the legend. */
function moved(c: Compared, shown: readonly Bar[], symbol: string): HTMLElement[] {
  const last = c.closes.findLastIndex((close) => close !== null);
  if (c.anchor === null || c.history.symbol === symbol || last < c.anchor) return [];
  const theirs = percentChange(c.closes[last]!, c.closes[c.anchor]!);
  const ours = percentChange(shown[last]!.close, shown[c.anchor]!.close);
  return [el("div", `${c.history.symbol} ${signed(theirs)} · ${symbol} ${signed(ours)} from ${shown[c.anchor]!.time} to ${shown[last]!.time}`, { style: `color:${c.color}` })];
}

/** The box to choose another stock in, after a place for a button for each one chosen. */
function makePicker(source: CompareSource, add: (text: string) => Promise<void>) {
  const asks = "Compare with…";
  const input = el("input", "", { type: "search", placeholder: asks, "aria-label": "Compare with another stock or index", list: "compare-found" });
  const found = el("datalist", "", { id: "compare-found" });
  const chips = el("span");
  const button = iconButton("compare", "Compare with other stocks or an index");
  const list = el("div", "", { class: "indicators", role: "dialog", "aria-label": "Compare" });
  list.append(input, chips, found);
  source.box.append(button, list);
  opensUnder(button, list);
  list.addEventListener("toggle", (event) => { if ((event as ToggleEvent).newState === "open") input.focus({ preventScroll: true }); });

  async function suggest() {
    const text = input.value;
    input.placeholder = asks;
    const matches = text.trim() ? await source.search(text).catch(() => []) : [];
    if (input.value === text) found.replaceChildren(...matches.map((m) => new Option(m.name, m.symbol)));
  }
  input.oninput = () => void suggest();
  input.onchange = () => {
    const text = input.value.trim();
    input.value = "";
    if (text) add(text).catch((error: Error) => (input.placeholder = error.message));
  };

  return {
    show(compared: readonly Compared[], remove: (c: Compared) => void) {
      chips.replaceChildren(...compared.map((c) => {
        const chip = el("button", `${c.history.symbol} ×`, { type: "button", style: `color:${c.color}`, title: `Stop comparing with ${c.history.symbol}` });
        chip.onclick = () => remove(c);
        return chip;
      }));
      button.classList.toggle("on", compared.length > 0);
      input.hidden = compared.length >= COLORS.length;
    },
  };
}

export function makeCompare(chart: IChartApi, source: CompareSource, changed: () => void) {
  let compared: Compared[] = [];
  let shown: Bar[] = [];
  let timeframe: Timeframe = "D";
  let symbol = "";
  const picker = makePicker(source, add);
  const has = (other: string) => compared.some((c) => c.history.symbol === other);

  const draw = (c: Compared) => drawFrom(c, Math.ceil(chart.timeScale().getVisibleLogicalRange()?.from ?? 0), shown, symbol);
  // Only up to the last day shown: on a past day the rest is still to come, and would move the latest week's or month's end.
  const upToShown = (bars: Bar[]) => bars.filter((b) => b.time <= (shown.at(-1)?.time ?? ""));
  const prepare = (c: Compared) => empty(c, align(shown, aggregate(upToShown(c.history.bars), timeframe)));

  function remove(c: Compared) {
    chart.removeSeries(c.series);
    compared = compared.filter((other) => other !== c);
    picker.show(compared, remove);
    changed();
  }

  async function add(text: string) {
    const [match] = await source.search(text);
    if (!match) throw new Error(`No match for ${text}`);
    const pointless = () => match.symbol === symbol || has(match.symbol);
    if (pointless()) return;
    const history = await source.load(match.symbol);
    // Another may have been added, or this one opened, while it loaded.
    const color = COLORS.find((free) => compared.every((c) => c.color !== free));
    if (!color || pointless()) return;
    const series = chart.addSeries(LineSeries, { ...LINE, color });
    const name = makeEndLabel(chart, series, "600 11px system-ui, sans-serif", () => ({ color, background: BACKGROUND }));
    const next: Compared = { history, series, name, color, closes: [], anchor: null };
    compared.push(next);
    prepare(next);
    draw(next);
    picker.show(compared, remove);
    changed();
  }

  chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
    if (compared.map(draw).includes(true)) changed();
  });

  return {
    /** Takes the lines off before the bars change, so that no days are left over from them. */
    clear() {
      shown = [];
      compared.forEach((c) => empty(c));
    },
    show(next: string, bars: Bar[], by: Timeframe) {
      [symbol, shown, timeframe] = [next, bars, by];
      compared.forEach(prepare);
      compared.forEach(draw);
    },
    /** A line of the legend for each. */
    describe: (): HTMLElement[] => compared.flatMap((c) => moved(c, shown, symbol)),
  };
}
