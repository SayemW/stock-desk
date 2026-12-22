// Drawing on the price chart: trend lines and price levels, kept per stock in this browser.
import type { IChartApi, ISeriesApi, ISeriesPrimitive, MouseEventParams, Time } from "lightweight-charts";
import { barFor, parseDrawings, type Drawing, type Point } from "../shared/drawings.ts";
import { el, price } from "./format.ts";

const COLOR = "#8b3f7d";
const key = (symbol: string) => `stock-desk:drawings:${symbol}`;

export function makeDrawings(chart: IChartApi, series: ISeriesApi<"Bar">, toolbar: HTMLElement) {
  let symbol = "";
  let times: string[] = [];
  let drawings: Drawing[] = [];
  let tool: Drawing["kind"] | null = null;
  /** The first end of a line being drawn, and where the pointer is. */
  let start: Point | null = null;
  let pointer: Point | null = null;
  let redraw = () => {};

  const x = (day: string) => {
    const bar = barFor(times, day);
    return bar === null ? null : chart.timeScale().timeToCoordinate(bar as Time);
  };

  const primitive: ISeriesPrimitive<Time> = {
    attached: ({ requestUpdate }) => (redraw = requestUpdate),
    paneViews: () => [{
      renderer: () => ({
        draw: (target) => target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.strokeStyle = context.fillStyle = COLOR;
          context.lineWidth = 1.5;
          context.font = "11px system-ui, sans-serif";
          const stroke = (x1: number, y1: number, x2: number, y2: number) => {
            context.beginPath();
            context.moveTo(x1, y1);
            context.lineTo(x2, y2);
            context.stroke();
          };
          const all = start && pointer ? [...drawings, { kind: "line" as const, from: start, to: pointer }] : drawings;
          for (const d of all) {
            if (d.kind === "level") {
              const y = series.priceToCoordinate(d.price);
              if (y === null) continue;
              stroke(0, y, mediaSize.width, y);
              context.fillText(price(d.price), 4, y - 3);
              continue;
            }
            const x1 = x(d.from.time), x2 = x(d.to.time);
            const y1 = series.priceToCoordinate(d.from.price), y2 = series.priceToCoordinate(d.to.price);
            if (x1 !== null && x2 !== null && y1 !== null && y2 !== null) stroke(x1, y1, x2, y2);
          }
          if (start) {
            const sx = x(start.time), sy = series.priceToCoordinate(start.price);
            if (sx !== null && sy !== null) context.fillRect(sx - 3, sy - 3, 6, 6);
          }
        }),
      }),
    }],
  };
  series.attachPrimitive(primitive);

  const line = el("button", "Line", { title: "Trend line: click its two ends" });
  const level = el("button", "Level", { title: "Price level: click a price" });
  const undo = el("button", "Undo", { title: "Remove the last drawing" });
  const clear = el("button", "Clear", { title: "Remove all drawings on this stock" });
  const hint = el("span", "", { role: "status" });
  toolbar.append(hint, line, level, undo, clear);

  function update() {
    line.setAttribute("aria-pressed", String(tool === "line"));
    level.setAttribute("aria-pressed", String(tool === "level"));
    undo.disabled = clear.disabled = drawings.length === 0;
    hint.textContent = tool === "level" ? "Click a price" : tool === "line" ? (start ? "Click the other end" : "Click one end") : "";
    redraw();
  }
  function choose(next: Drawing["kind"] | null) {
    tool = next;
    start = pointer = null;
    update();
  }
  function keep() {
    try {
      localStorage.setItem(key(symbol), JSON.stringify(drawings));
    } catch {
      hint.textContent = "Couldn't save the drawing in this browser";
    }
  }
  line.onclick = () => choose(tool === "line" ? null : "line");
  level.onclick = () => choose(tool === "level" ? null : "level");
  undo.onclick = () => {
    drawings.pop();
    update();
    keep();
  };
  clear.onclick = () => {
    if (!confirm(`Remove all drawings on ${symbol}?`)) return;
    drawings = [];
    choose(null);
    keep();
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && tool) choose(null);
  });

  /** Where a click or the pointer is, if that's on the price pane. */
  function at(event: MouseEventParams): { time: string | null; price: number } | null {
    if (!event.point || (event.paneIndex ?? 0) !== 0) return null;
    const value = series.coordinateToPrice(event.point.y);
    return value === null || value <= 0 ? null : { time: (event.time as string | undefined) ?? null, price: value };
  }
  chart.subscribeClick((event) => {
    const point = tool && at(event);
    if (!point) return;
    if (tool === "level") drawings.push({ kind: "level", price: point.price });
    else {
      // A line's ends sit on bars.
      if (!point.time) return;
      if (!start) {
        start = { time: point.time, price: point.price };
        return update();
      }
      drawings.push({ kind: "line", from: start, to: { time: point.time, price: point.price } });
    }
    choose(null);
    keep();
  });
  chart.subscribeCrosshairMove((event) => {
    if (!start) return;
    const point = at(event);
    pointer = point?.time ? { time: point.time, price: point.price } : null;
    redraw();
  });

  return {
    /** Shows the drawings of the stock now on the chart, over its bars. */
    show(next: string, barTimes: string[]) {
      times = barTimes;
      if (next !== symbol) {
        symbol = next;
        drawings = parseDrawings(localStorage.getItem(key(symbol)));
        choose(null);
      } else update();
    },
  };
}
