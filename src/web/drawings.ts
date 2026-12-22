// Drawing on the price chart: trend lines and price levels, kept per stock in this browser.
import type { IChartApi, ISeriesApi, MouseEventParams, Time } from "lightweight-charts";
import { barFor, parseDrawings, type Drawing, type Point } from "../shared/drawings.ts";
import { el, price } from "./format.ts";
import { iconButton } from "./icons.ts";
import { own } from "./keep.ts";
import { overlay, type Scope } from "./overlay.ts";

const COLOR = "#8b3f7d";
const key = (symbol: string) => `stock-desk:drawings:${symbol}`;
const kept = (symbol: string) => parseDrawings(own.getItem(key(symbol)));

/** The earliest day a line on the stock's chart reaches back to, or null. */
export function earliestLine(symbol: string): string | null {
  const days = kept(symbol).flatMap((d) => (d.kind === "line" ? [d.from.time, d.to.time] : []));
  return days.length ? days.reduce((a, b) => (a < b ? a : b)) : null;
}

/** The buttons, in the order they stand. */
function makeButtons(toolbar: HTMLElement) {
  const buttons = {
    line: iconButton("line", "Trend line: click its two ends"),
    level: iconButton("level", "Price level: click a price"),
    undo: iconButton("undo", "Remove the last drawing"),
    clear: iconButton("clear", "Remove all drawings on this stock"),
  };
  const hint = el("span", "", { role: "status" });
  toolbar.append(hint, ...Object.values(buttons));
  return { ...buttons, hint };
}

type Buttons = ReturnType<typeof makeButtons>;

/** Puts a day and a price on the screen; null for one that isn't on it. */
type Place = (point: Point) => { x: number; y: number } | null;

function drawLine(context: CanvasRenderingContext2D, from: ReturnType<Place>, to: ReturnType<Place>) {
  if (!from || !to) return;
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
  context.stroke();
}

interface State {
  drawings: Drawing[];
  tool: Drawing["kind"] | null;
  /** The first end of a line being drawn, and where the pointer is. */
  start: Point | null;
  pointer: Point | null;
}

function paint({ context, mediaSize }: Scope, { drawings, start, pointer }: State, place: Place, y: (price: number) => number | null) {
  context.strokeStyle = context.fillStyle = COLOR;
  context.lineWidth = 1.5;
  context.font = "11px system-ui, sans-serif";
  for (const d of drawings) {
    if (d.kind === "line") {
      drawLine(context, place(d.from), place(d.to));
      continue;
    }
    const at = y(d.price);
    if (at === null) continue;
    drawLine(context, { x: 0, y: at }, { x: mediaSize.width, y: at });
    context.fillText(price(d.price), 4, at - 3);
  }
  const from = start && place(start);
  if (from) context.fillRect(from.x - 3, from.y - 3, 6, 6);
  if (from && pointer) drawLine(context, from, place(pointer));
}

const HINTS = { level: "Click a price", line: "Click one end" };

function showState(buttons: Buttons, { drawings, tool, start }: State) {
  buttons.line.setAttribute("aria-pressed", String(tool === "line"));
  buttons.level.setAttribute("aria-pressed", String(tool === "level"));
  // Only there when there is something to take away.
  buttons.undo.hidden = buttons.clear.hidden = drawings.length === 0;
  buttons.hint.textContent = start ? "Click the other end" : tool ? HINTS[tool] : "";
}

function save(symbol: string, drawings: Drawing[]): boolean {
  try {
    own.setItem(key(symbol), JSON.stringify(drawings));
    return true;
  } catch {
    return false;
  }
}

export function makeDrawings(chart: IChartApi, series: ISeriesApi<"Bar">, toolbar: HTMLElement) {
  let symbol = "";
  let times: string[] = [];
  let state: State = { drawings: [], tool: null, start: null, pointer: null };
  const buttons = makeButtons(toolbar);

  const y = (value: number) => series.priceToCoordinate(value);
  const place: Place = (point) => {
    const bar = barFor(times, point.time);
    const x = bar === null ? null : chart.timeScale().timeToCoordinate(bar as Time);
    const at = y(point.price);
    return x === null || at === null ? null : { x, y: at };
  };
  const redraw = overlay(series, (scope) => paint(scope, state, place, y));

  function set(next: Partial<State>) {
    state = { ...state, ...next };
    showState(buttons, state);
    redraw();
  }
  // Nothing to undo until a stock is shown.
  showState(buttons, state);
  const choose = (tool: State["tool"]) => set({ tool, start: null, pointer: null });
  function change(drawings: Drawing[], tool: State["tool"] = null) {
    set({ drawings, tool, start: null, pointer: null });
    if (!save(symbol, drawings)) buttons.hint.textContent = "Couldn't save the drawing in this browser";
  }
  listen(chart, series, buttons, {
    press: (tool) => choose(state.tool === tool ? null : tool),
    // The tool stays in hand, to put a misplaced drawing right.
    undo: () => change(state.drawings.slice(0, -1), state.tool),
    clear: () => {
      if (confirm(`Remove all drawings on ${symbol}?`)) change([]);
    },
    inHand: () => state.tool !== null,
    cancel: () => choose(null),
    click({ time, price: value }) {
      const { tool, start, drawings } = state;
      if (tool === "level") return change([...drawings, { kind: "level", price: value }]);
      // A line's ends sit on bars.
      if (tool !== "line" || !time) return;
      if (start) change([...drawings, { kind: "line", from: start, to: { time, price: value } }]);
      else set({ start: { time, price: value } });
    },
    move(at) {
      if (state.start) set({ pointer: at?.time ? { time: at.time, price: at.price } : null });
    },
  });

  return {
    /** Whether a click draws. */
    inHand: () => state.tool !== null,
    heard(changed: string | null) { if (symbol && (changed === key(symbol) || changed === null)) set({ drawings: kept(symbol) }); },
    /** Shows the drawings of the stock now on the chart, over its bars. */
    show(next: string, barTimes: string[]) {
      times = barTimes;
      if (next === symbol) return redraw();
      symbol = next;
      set({ drawings: kept(symbol), tool: null, start: null, pointer: null });
    },
  };
}

/** A place on the price pane; between bars it has no time. */
interface At { time: string | null; price: number }
interface Actions {
  press: (tool: Drawing["kind"]) => void;
  undo: () => void;
  clear: () => void;
  /** Whether a tool is in use. */
  inHand: () => boolean;
  cancel: () => void;
  click: (at: At) => void;
  move: (at: At | null) => void;
}

function listen(chart: IChartApi, series: ISeriesApi<"Bar">, buttons: Buttons, actions: Actions) {
  buttons.line.onclick = () => actions.press("line");
  buttons.level.onclick = () => actions.press("level");
  buttons.undo.onclick = actions.undo;
  buttons.clear.onclick = actions.clear;
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !actions.inHand()) return;
    actions.cancel();
    // Used up, or it would also leave the past day.
    e.preventDefault();
  });
  /** Where a click or the pointer is, if that's on the price pane. */
  const at = (event: MouseEventParams): At | null => {
    if (!event.point || (event.paneIndex ?? 0) !== 0) return null;
    const value = series.coordinateToPrice(event.point.y);
    return value === null || value <= 0 ? null : { time: (event.time as string | undefined) ?? null, price: value };
  };
  chart.subscribeClick((event) => {
    const point = at(event);
    if (point) actions.click(point);
  });
  chart.subscribeCrosshairMove((event) => actions.move(at(event)));
}
