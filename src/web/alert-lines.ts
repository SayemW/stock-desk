// The alerts of the stock on the chart: a thin line at each level with a bell at its end. A line for a
// price can be dragged; a right-click anywhere on the prices offers what belongs there.
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import { levels, type StockAlert } from "../shared/alerts.ts";
import { toCent, type Average } from "./alert-set.ts";
import type { ChartColors } from "./chart-colours.ts";
import { onMenu, type Spot } from "./context-menu.ts";
import { price } from "./format.ts";
import { DRAWN } from "./icons.ts";
import { nearest } from "./near.ts";
import { overlay, type Scope } from "./overlay.ts";

/** An alert, and what it waits for now. */
export interface AlertLine { alert: StockAlert; level: number }

/** What a right-click was on. */
export interface Clicked { symbol: string; price: number; average: Average | null; line: AlertLine | null }

/** What the chart asks of the alerts. */
export interface ChartAlerts {
  of(symbol: string): AlertLine[];
  offer(at: Spot, clicked: Clicked): void;
  /** Moves an alert to another price; the pointer let go there. */
  move(alert: StockAlert, price: number, at: Spot): void;
}

/** How far the pointer goes, in pixels, before that's a drag. */
const DRAGGED = 3;
/** A finger drags a line only by its bell, or it would do so when it moves the chart. */
const BELL = 34;
const SIZE = 13;

const textOf = ({ alert, level }: AlertLine) =>
  [alert.met ? "Met" : "", alert.kind === "price" ? "" : levels[alert.kind], price(level)].filter(Boolean).join(" ");

// Made when it's first drawn: only a browser has these.
let bell: Path2D | undefined;

function paintLine({ context, mediaSize: { width } }: Scope, line: AlertLine, y: number, colors: ChartColors) {
  const text = textOf(line), at = Math.round(y) + 0.5;
  context.save();
  context.strokeStyle = context.fillStyle = line.alert.met ? colors.text : colors.alert;
  context.font = "11px system-ui, sans-serif";
  const left = width - SIZE - 10 - context.measureText(text).width;
  context.lineWidth = 1;
  context.setLineDash(line.alert.met ? [2, 4] : [6, 3]);
  context.beginPath();
  context.moveTo(0, at);
  context.lineTo(left - 4, at);
  context.stroke();
  context.setLineDash([]);
  // On the chart's own colour, so that the dashes of another line don't run through it. The bars are drawn over it.
  context.save();
  context.fillStyle = colors.background;
  context.fillRect(left - 2, at - 8, width - left, 16);
  context.restore();
  context.textBaseline = "middle";
  context.fillText(text, left, at);
  context.translate(width - SIZE - 3, at - SIZE / 2);
  context.scale(SIZE / 16, SIZE / 16);
  context.lineWidth = 1.5;
  context.stroke(bell ??= new Path2D(DRAWN.alerts));
  context.restore();
}

interface Around {
  colors: ChartColors;
  alerts: ChartAlerts;
  /** Which average runs through this place; charts that have none leave it out. */
  averageAt?: (at: Spot) => Average | null;
  /** Whether the pointer is drawing. */
  busy?: () => boolean;
}

/** Turns a place in the window into one on the prices, and its height into a price. */
function placesOf(chart: IChartApi, series: ISeriesApi<"Bar">) {
  const root = chart.chartElement();
  return {
    /** From the chart's corner; null for a place beside the prices or under them. */
    within({ x, y }: Spot): Spot | null {
      const box = root.getBoundingClientRect(), at = { x: x - box.left, y: y - box.top };
      return at.y >= 0 && at.y <= chart.panes()[0]!.getHeight() && at.x >= 0 && at.x <= box.width ? at : null;
    },
    priceAt(y: number): number | null {
      const value = series.coordinateToPrice(y);
      return value !== null && value > 0 ? toCent(value) : null;
    },
  };
}
type Places = ReturnType<typeof placesOf>;

interface Hands {
  /** The line to take hold of here, or null. */
  take(at: Spot, touch: boolean): AlertLine | null;
  /** The line as it is now under the pointer. */
  moved(from: AlertLine, to: AlertLine): void;
  dropped(line: AlertLine, at: Spot): void;
  /** Called at the end, moved or not. */
  done(): void;
}

/** Dragging a line up and down. Gives whether one is held, and lets it go. */
function draggable(root: HTMLElement, { within, priceAt }: Places, { take, moved, dropped, done }: Hands) {
  let drag: { line: AlertLine; from: number; moved: boolean } | null = null;
  const spot = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
  const end = () => { drag = null; done(); };
  root.addEventListener("pointerdown", (event) => {
    const at = event.button === 0 ? within(spot(event)) : null, line = at && take(at, event.pointerType === "touch");
    if (!line) return;
    drag = { line, from: at.y, moved: false };
    root.setPointerCapture(event.pointerId);
  }, true);
  root.addEventListener("pointermove", (event) => {
    const at = drag && within(spot(event)), level = at && priceAt(at.y);
    if (!drag || !at || level === null) return;
    drag.moved ||= Math.abs(at.y - drag.from) > DRAGGED;
    if (!drag.moved) return;
    const next = { ...drag.line, level };
    moved(drag.line, next);
    drag.line = next;
  }, true);
  root.addEventListener("pointerup", (event) => {
    if (!drag) return;
    const { line, moved: far } = drag;
    drag = null;
    if (far) dropped(line, spot(event));
    done();
  }, true);
  root.addEventListener("pointercancel", () => { if (drag) end(); }, true);
  // While a line is dragged, the chart under it stays. The library listens to these on elements within.
  const keep = (event: Event) => {
    if (!drag) return;
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
  };
  for (const type of ["mousedown", "touchstart", "touchmove"]) root.addEventListener(type, keep, { capture: true, passive: false });
  return { held: () => drag !== null, release: () => { drag = null; } };
}

export function makeAlertLines(chart: IChartApi, series: ISeriesApi<"Bar">, { colors, alerts, averageAt = () => null, busy = () => false }: Around) {
  let symbol = "", lines: AlertLine[] = [];
  const root = chart.chartElement(), places = placesOf(chart, series);
  const heightOf = ({ level }: AlertLine) => series.priceToCoordinate(level);
  const under = (y: number) => lines[nearest(lines.map(heightOf), y)] ?? null;

  const redraw = overlay(series, (scope) => {
    for (const line of lines) {
      const y = heightOf(line);
      if (y !== null) paintLine(scope, line, y, colors);
    }
  }, "bottom", (_, y) => {
    const line = busy() ? null : under(y);
    return line ? { cursorStyle: line.alert.kind === "price" ? "ns-resize" : "default", externalId: "alert", zOrder: "top" } : null;
  });

  function refresh() {
    // One being dragged stays under the pointer; all are drawn anew when it's let go.
    if (hold.held()) return;
    lines = symbol ? alerts.of(symbol) : [];
    redraw();
  }
  const hold = draggable(root, places, {
    take({ x, y }, touch) {
      const line = busy() ? null : under(y), width = chart.timeScale().width();
      return line?.alert.kind === "price" && x <= width && (!touch || x >= width - BELL) ? line : null;
    },
    moved(from, to) {
      lines = lines.map((line) => (line === from ? to : line));
      redraw();
    },
    dropped: ({ alert, level }, at) => alerts.move(alert, level, at),
    // Also where it couldn't go there: then it's back at its old place.
    done: refresh,
  });

  onMenu(root, (spot) => {
    const at = places.within(spot), value = at && places.priceAt(at.y);
    if (!at || value === null || !symbol) return false;
    // A finger that rested on a line isn't going to move it.
    hold.release();
    alerts.offer(spot, { symbol, price: value, average: averageAt(at), line: under(at.y) });
    return true;
  });
  return {
    show(next: string) { symbol = next; hold.release(); refresh(); },
    refresh,
  };
}
