// Measuring on the chart: a box from one point to another, with the change, the bars, the time and the volume
// between them. It is never kept, and gone with the next click, stock or timeframe.
import type { IChartApi, ISeriesApi, ISeriesPrimitive, ISeriesPrimitiveAxisView, Time } from "lightweight-charts";
import { toCent } from "./alert-set.ts";
import { loadLater } from "./build.ts";
import type { ChartColors } from "./chart-colours.ts";
import { el, price, shortDay } from "./format.ts";
import { iconButton } from "./icons.ts";
import { overlay } from "./overlay.ts";

/** A bar's time as the chart has it: a day, or within the day New York's clock in seconds, as if it were UTC. */
export type When = string | number;
export interface Point { time: When; price: number }
/** With `high` and `low` where a volume of 0 can mean that it isn't known. */
export interface Measurable { time: When; volume: number; high?: number; low?: number }

/** A chart that can be measured on. */
interface Face {
  chart: IChartApi;
  series: ISeriesApi<"Bar">;
  bars: () => readonly Measurable[];
  /** Whether the pointer is drawing. */
  busy?: () => boolean;
}

export interface Span { face: Face; from: Point; to: Point }
interface State {
  /** Null while the first point is still to come. */
  span: Span | null;
  /** The second point is set, and the box stays. */
  stands: boolean;
}

/** How far the pointer goes, in pixels, before that's a drag and not a click. */
const DRAGGED = 4;
export const seconds = (time: When) => (typeof time === "number" ? time : Date.parse(time) / 1000);

export interface Spot { x: number; y: number }

export const placeOf = ({ chart, series }: Face, { time, price: at }: Point): Spot | null => {
  const x = chart.timeScale().timeToCoordinate(time as Time), y = series.priceToCoordinate(at);
  return x === null || y === null ? null : { x, y };
};

/** Written as the scale writes the time under the pointer. */
const whenText = (time: When) => {
  const at = new Date(seconds(time) * 1000).toISOString();
  return `${shortDay(at.slice(0, 10))} '${at.slice(2, 4)}${typeof time === "number" ? ` ${at.slice(11, 16)}` : ""}`;
};

/** Both prices on the price scale and both times on the time scale, while `span` gives them. */
function marksOn(face: Face, span: () => State["span"], colors: ChartColors): Pick<ISeriesPrimitive<Time>, "priceAxisViews" | "timeAxisViews"> {
  const mark = (end: "from" | "to", along: "x" | "y", text: (point: Point) => string): ISeriesPrimitiveAxisView => {
    const point = () => span()?.[end];
    return {
      coordinate: () => { const at = point(); return (at && placeOf(face, at)?.[along]) ?? -100; },
      text: () => { const at = point(); return at ? text(at) : ""; },
      textColor: () => colors.background, backColor: () => colors.ink, visible: () => !!point(),
    };
  };
  const both = (along: "x" | "y", text: (point: Point) => string) => [mark("from", along, text), mark("to", along, text)];
  // One list for good: the library takes a new one as a change.
  const prices = both("y", (point) => price(point.price)), times = both("x", (point) => whenText(point.time));
  return { priceAxisViews: () => prices, timeAxisViews: () => times };
}

/** The nearest bar and the price at a place in the window. `clamped` takes the edge for a place beyond the prices. */
function pointAt({ chart, series }: Face, event: PointerEvent, clamped: boolean): Point | null {
  const box = chart.chartElement().getBoundingClientRect(), width = chart.timeScale().width(), height = chart.panes()[0]!.getHeight();
  const x = event.clientX - box.left, y = event.clientY - box.top;
  if (!clamped && (x < 0 || x > width || y < 0 || y > height)) return null;
  const last = series.data().length - 1, at = chart.timeScale().coordinateToLogical(Math.max(0, Math.min(width, x)));
  const bar = at === null ? null : series.dataByIndex(Math.max(0, Math.min(last, Math.round(at)))), value = series.coordinateToPrice(Math.max(0, Math.min(height, y)));
  return bar && value !== null && value > 0 ? { time: bar.time as When, price: toCent(value) } : null;
}

const HINTS = { begin: "Click where to begin", end: "Click where to end" };

/** The button with what to do next beside it. Escape does what `end` says, if there is something to end. */
function makeButton(box: HTMLElement, { press, end }: { press: () => void; end: () => boolean }) {
  const button = iconButton("ruler", "Measure: click two points, or drag. On the chart, Shift and a click does the same");
  const hint = el("span", "", { role: "status" });
  box.append(hint, button);
  button.onclick = press;
  document.addEventListener("keydown", (event) => {
    // Used up, or it would also leave the past day.
    if (event.key === "Escape" && end()) event.preventDefault();
  });
  return (state: State | null) => {
    const open = state !== null && !state.stands;
    button.setAttribute("aria-pressed", String(open));
    hint.textContent = open ? HINTS[state.span ? "end" : "begin"] : "";
  };
}

/** The button, and measuring on every chart given to `over`. */
export function makeRuler(box: HTMLElement, colors: ChartColors) {
  let state: State | null = null;
  let paint: typeof import("./measure-box.ts").paintMeasured | null = null;
  const redraws: (() => void)[] = [];
  const redraw = () => { for (const one of redraws) one(); };
  function set(next: State | null) {
    if (next === state) return;
    state = next;
    say(state);
    redraw();
    // It is there already, unless somebody measures in the page's first seconds. The next move asks again.
    if (state && !paint) loadLater().then((later) => { paint = later.paintMeasured; redraw(); }, () => {});
  }
  const end = () => set(null);
  /** From the first point, or the button, until the second one. */
  const inHand = () => state !== null && !state.stands;
  const say = makeButton(box, {
    press: () => set(inHand() ? null : { span: null, stands: false }),
    end: () => { const had = state !== null; end(); return had; },
  });
  say(state);

  /** Puts the second point where the pointer is. */
  function reach(face: Face, event: PointerEvent, stands = false) {
    const span = state?.span, to = span?.face === face && pointAt(face, event, true);
    if (span && to) set({ span: { ...span, to }, stands });
  }
  /** What a press on the prices does; null where it isn't for measuring. */
  function press(face: Face, event: PointerEvent): "begun" | "taken" | null {
    const at = event.button === 0 && !face.busy?.() ? pointAt(face, event, false) : null;
    if (!at) return null;
    if (inHand() && state!.span) reach(face, event);
    else if (inHand() || event.shiftKey) {
      set({ span: { face, from: at, to: at }, stands: false });
      return "begun";
    } else if (state) end();
    else return null;
    return "taken";
  }

  return {
    end, inHand,
    /** Has to come before whatever else listens to a press on this chart. */
    over(face: Face) {
      const span = () => (state?.span?.face === face ? state.span : null);
      redraws.push(overlay(face.series, (scope) => { const now = span(); if (now) paint?.(scope, now, colors); }, "top", undefined, marksOn(face, span, colors)));
      listen(face.chart.chartElement(), {
        press: (event) => press(face, event),
        move: (event) => { if (inHand()) reach(face, event); },
        // A click sets the first point, and the box goes on with the pointer.
        release(event, isFirst) { if (inHand() && !isFirst) reach(face, event, true); },
        isMeasuring: () => inHand() && span() !== null,
      });
    },
  };
}

interface Hands {
  press(event: PointerEvent): "begun" | "taken" | null;
  move(event: PointerEvent): void;
  /** `isFirst` is a click, not a drag, that set the first point. */
  release(event: PointerEvent, isFirst: boolean): void;
  isMeasuring(): boolean;
}

/** While it's measured the chart under it stays. The library listens on elements within, so nothing gets to them. */
function listen(root: HTMLElement, { press, move, release, isMeasuring }: Hands) {
  let down: { x: number; y: number; began: boolean; far: boolean } | null = null;
  root.addEventListener("pointerdown", (event) => {
    const done = press(event);
    if (!done) return;
    down = { x: event.clientX, y: event.clientY, began: done === "begun", far: false };
    root.setPointerCapture(event.pointerId);
    event.stopImmediatePropagation();
  }, true);
  root.addEventListener("pointermove", (event) => {
    if (down) down.far ||= Math.hypot(event.clientX - down.x, event.clientY - down.y) > DRAGGED;
    move(event);
  }, true);
  root.addEventListener("pointerup", (event) => {
    if (!down) return;
    const { began, far } = down;
    down = null;
    release(event, began && !far);
  }, true);
  root.addEventListener("pointercancel", () => { down = null; }, true);
  const keep = (event: Event) => {
    if (!down && !(event.type === "wheel" && isMeasuring())) return;
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
  };
  for (const type of ["mousedown", "touchstart", "touchmove", "wheel"]) root.addEventListener(type, keep, { capture: true, passive: false });
}
