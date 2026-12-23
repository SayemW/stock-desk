// The Market panel: the indexes, their days of heavy selling, and how much of the market is rising.
import { INDEXES, sellingDays } from "../shared/market.ts";
import { withPrice, type LiveQuote } from "../shared/live.ts";
import { percentChange, sma } from "../shared/series.ts";
import type { Bar, Breadth, History, Market } from "../shared/types.ts";
import { unknownDays } from "../shared/unknown-days.ts";
import { direction, el, price, signed } from "./format.ts";
import type { Also } from "./live.ts";
import type { Panel } from "./panels.ts";
import { pastDay } from "./past.ts";

// The colours of these two averages on the chart (the brown a touch stronger, to hold up as a thin line).
const LINES = [
  { key: "above50", label: "Above 50-day", color: "#2456a6" },
  { key: "above200", label: "Above 200-day", color: "#9c6820" },
] as const;

const percent = (x: number | null) => (x === null ? "—" : `${x.toFixed(0)}%`);

function svg(name: string, attributes: Record<string, string | number>) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

/** The two shares over time, on one scale from 0 to 100. */
function trend(days: Breadth[]): HTMLElement[] {
  const width = 228, height = 90, left = 26;
  const x = (i: number) => left + (i / Math.max(1, days.length - 1)) * (width - left);
  const y = (v: number) => 4 + (1 - v / 100) * (height - 8);
  const chart = svg("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", role: "img", "aria-label": "Share of stocks above their averages over the past year" });
  for (const v of [0, 50, 100]) {
    chart.append(svg("line", { x1: left, x2: width, y1: y(v), y2: y(v), stroke: "var(--line)" }));
    const label = svg("text", { x: left - 4, y: y(v) + 3, "text-anchor": "end", "font-size": 9, fill: "var(--dim)" });
    label.textContent = `${v}%`;
    chart.append(label);
  }
  for (const line of LINES) {
    const points = days.flatMap((d, i) => (d[line.key] === null ? [] : [`${x(i).toFixed(1)},${y(d[line.key]!).toFixed(1)}`]));
    chart.append(svg("polyline", { points: points.join(" "), fill: "none", stroke: line.color, "stroke-width": 1.5 }));
  }
  const cursor = svg("line", { y1: 0, y2: height, stroke: "var(--dim)", visibility: "hidden" });
  chart.append(cursor);

  const legend = el("div", "", { class: "legend" });
  for (const line of LINES) {
    const item = el("span");
    item.append(el("i", "", { style: `background:${line.color}` }), line.label);
    legend.append(item);
  }
  const span = `${days[0]!.date} to ${days.at(-1)!.date}`;
  const readout = el("div", span, { class: "readout" });
  chart.addEventListener("pointermove", (event) => {
    const box = chart.getBoundingClientRect();
    const at = (((event as PointerEvent).clientX - box.left) / box.width) * width;
    const i = Math.max(0, Math.min(days.length - 1, Math.round(((at - left) / (width - left)) * (days.length - 1))));
    const day = days[i]!;
    cursor.setAttribute("x1", String(x(i)));
    cursor.setAttribute("x2", String(x(i)));
    cursor.setAttribute("visibility", "visible");
    readout.textContent = `${day.date}: ${percent(day.above50)} and ${percent(day.above200)}`;
  });
  chart.addEventListener("pointerleave", () => {
    cursor.setAttribute("visibility", "hidden");
    readout.textContent = span;
  });
  const holder = el("div", "", { class: "trend" });
  holder.append(chart);
  return [legend, holder, readout];
}

function facts(rows: [string, string][]) {
  const list = el("dl", "", { class: "figures" });
  for (const [label, value] of rows) list.append(el("dt", label), el("dd", value));
  return list;
}

function breadth(market: Market): HTMLElement[] {
  const last = market.days.at(-1);
  if (!last) return [el("p", "No stock prices yet. This fills as the download goes.")];
  const count = (n: number | null) => (n === null ? "—" : n.toLocaleString());
  return [
    facts([
      ["Above 50-day average", percent(last.above50)],
      ["Above 200-day average", percent(last.above200)],
      ["Closed up / down", `${count(last.up)} / ${count(last.down)}`],
      ["New year highs / lows", `${count(last.highs)} / ${count(last.lows)}`],
    ]),
    ...trend(market.days),
    el("p", `${last.date}, ${last.stocks.toLocaleString()} of ${market.expected.toLocaleString()} stocks${market.complete ? "" : " (download not complete)"}`),
  ];
}

function selling(bars: Bar[]): HTMLElement[] {
  return [
    el("div", `Heavy-selling days in the last 25: ${sellingDays(bars).length}`),
    ...unknownDays(bars).map((day) => el("div", `${day}: not known, Yahoo’s volume isn’t complete`)),
  ];
}

/** `newest` is the last day that any of the indexes has. */
function ofIndex(bars: Bar[], volume: boolean, newest: string): HTMLElement[] {
  const { close, time } = bars.at(-1)!, change = percentChange(close, bars.at(-2)!.close), closes = bars.map((b) => b.close);
  const side = (length: number) => `${close > sma(closes, length).at(-1)! ? "above" : "below"} ${length}-day`;
  return [
    el("span", `${price(close)} `),
    // The change of the day before would be taken for the newest day's.
    ...(time < newest ? [el("div", `${time}; no price of ${newest} yet`)] : [el("span", signed(change), { class: direction(change) })]),
    el("div", `${side(50)}, ${side(200)}`),
    ...(volume ? selling(bars) : []),
  ];
}

export function marketPanel(load: {
  prices(symbol: string): Promise<History>;
  market(): Promise<Market>;
  open(symbol: string): void;
  /** Has the latest prices of these told while the market trades; null ends it. */
  live(also: Also | null): void;
}): Panel {
  return {
    id: "market",
    title: "Market",
    general: true,
    render(root) {
      const moves = new Map<string, (quote: LiveQuote) => void>();
      const asked = INDEXES.map((index) => load.prices(index.symbol));
      const newest = Promise.allSettled(asked).then((all) => all.flatMap((one) => (one.status === "fulfilled" ? one.value.bars.at(-1)!.time : [])).sort().at(-1) ?? "");
      for (const [i, index] of INDEXES.entries()) {
        const button = el("button", index.name, { class: "index" });
        button.onclick = () => load.open(index.symbol);
        const detail = el("div", "Getting prices…", { class: "detail" });
        root.append(button, detail);
        Promise.all([asked[i]!, newest]).then(
          ([history, day]) => {
            detail.replaceChildren(...ofIndex(history.bars, index.volume, day));
            let shown = history.bars.at(-1)!.close;
            moves.set(index.symbol, (quote) => {
              const now = quote.price === shown ? null : withPrice(history, quote);
              if (!now) return;
              shown = quote.price;
              const { time } = now.bars.at(-1)!;
              detail.replaceChildren(...ofIndex(now.bars, index.volume, time > day ? time : day));
            });
          },
          (error) => (detail.textContent = (error as Error).message),
        );
      }
      // A past day's panel stays as it was then.
      load.live(pastDay() ? null : { symbols: INDEXES.map((i) => i.symbol), act: (quotes) => { for (const [symbol, move] of moves) if (quotes[symbol]) move(quotes[symbol]); } });
      const rest = el("div", "Counting stocks…");
      root.append(el("h3", "All US stocks"), rest);
      load.market().then(
        (market) => rest.replaceChildren(...breadth(market)),
        (error) => (rest.textContent = (error as Error).message),
      );
    },
    closed: () => load.live(null),
  };
}
