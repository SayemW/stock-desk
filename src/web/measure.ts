// Measuring on the chart: a box from one point to another, with the change, the bars, the time and the volume
// between them. It is never kept, and gone with the next click, stock or timeframe.
import type { IChartApi, ISeriesApi, ISeriesPrimitive, ISeriesPrimitiveAxisView, Time } from "lightweight-charts";
import { percentChange } from "../shared/series.ts";
import { toCent } from "./alert-set.ts";
import type { ChartColors } from "./chart-colours.ts";
import { underTools } from "./chart-heights.ts";
import { amount, el, price, shortDay, signed } from "./format.ts";
import { iconButton } from "./icons.ts";
import { overlay, type Scope } from "./overlay.ts";

/** A bar's time as the chart has it: a day, or within the day New York's clock in seconds, as if it were UTC. */
type When = string | number;
export interface Point { time: When; price: number }
export interface Measurable { time: When; volume: number }

/** A chart that can be measured on. */
interface Face {
  chart: IChartApi;
  series: ISeriesApi<"Bar">;
  bars: () => readonly Measurable[];
  /** Whether the pointer is drawing. */
  busy?: () => boolean;
}

interface State {
  /** Null while the first point is still to come. */
  span: { face: Face; from: Point; to: Point } | null;
  /** The second point is set, and the box stays. */
  stands: boolean;
}

/** How far the pointer goes, in pixels, before that's a drag and not a click. */
const DRAGGED = 4;
const MINUTE = 60, HOUR = 3600, DAY = 86_400;

const many = (count: number, what: string) => `${count} ${what}${Math.abs(count) === 1 ? "" : "s"}`;
/** With as many places as the price it began at has. */
const changeText = (change: number, from: number) =>
  `${change > 0 ? "+" : ""}${Math.abs(change) < 1 ? change.toFixed(from < 1 ? 4 : 2) : price(change)}`;
const seconds = (time: When) => (typeof time === "number" ? time : Date.parse(time) / 1000);

function timeText(from: When, to: When): string {
  const passed = seconds(to) - seconds(from), long = Math.abs(passed), sign = passed < 0 ? "-" : "";
  if (typeof from === "string" || long % DAY === 0) return many(Math.round(passed / DAY), "day");
  const days = Math.floor(long / DAY), hours = Math.floor((long % DAY) / HOUR), minutes = (long % HOUR) / MINUTE;
  return sign + [days && many(days, "day"), hours && `${hours} h`, minutes && `${minutes} min`].filter(Boolean).join(" ");
}

/**
 * What lies between two points, in words. The bars are counted from the one it begins on, which isn't one
 * of them, and the volume is theirs.
 */
export function measured({ from, to }: { from: Point; to: Point }, bars: readonly Measurable[]) {
  const [first, last] = [from, to].map(({ time }) => bars.findIndex((bar) => bar.time === time)) as [number, number];
  const change = to.price - from.price, count = last - first;
  const crossed = count < 0 ? bars.slice(last, first) : bars.slice(first + 1, last + 1);
  return {
    rises: change >= 0,
    lines: [
      `${changeText(change, from.price)} (${signed(percentChange(to.price, from.price))})`,
      `${many(count, "bar")}, ${timeText(from.time, to.time)}`,
      ...(count ? [`Volume ${amount(crossed.reduce((sum, bar) => sum + bar.volume, 0))}`] : []),
    ],
  };
}

interface Spot { x: number; y: number }

const placeOf = ({ chart, series }: Face, { time, price: at }: Point): Spot | null => {
  const x = chart.timeScale().timeToCoordinate(time as Time), y = series.priceToCoordinate(at);
  return x === null || y === null ? null : { x, y };
};

function arrow(context: CanvasRenderingContext2D, from: Spot, to: Spot) {
  const long = Math.hypot(to.x - from.x, to.y - from.y);
  if (long < 1) return;
  const [x, y] = [(to.x - from.x) / long, (to.y - from.y) / long], head = Math.min(5, long);
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
  for (const side of [1, -1]) {
    context.moveTo(to.x, to.y);
    context.lineTo(to.x - head * (x + side * y), to.y - head * (y - side * x));
  }
  context.stroke();
}

/** How far down the tools and the figures beside them cover the chart between two places across. */
function covered(chart: IChartApi, left: number, right: number): number {
  const root = chart.chartElement().getBoundingClientRect(), box = document.querySelector("#block")?.getBoundingClientRect();
  const isUnder = box && box.left - root.left < right && box.right - root.left > left;
  return Math.max(underTools(chart), isUnder ? box.bottom - root.top : 0);
}

/** The words, over the box where it rises and under it where it falls, where they can be read. */
function write({ context, mediaSize }: Scope, lines: string[], [from, to]: [Spot, Spot], { color, colors, chart }: { color: string; colors: ChartColors; chart: IChartApi }) {
  context.font = "600 12px system-ui, sans-serif";
  const width = Math.max(...lines.map((line) => context.measureText(line).width)) + 16, height = lines.length * 16 + 8;
  const left = Math.max(4, Math.min(mediaSize.width - width - 4, (from.x + to.x - width) / 2));
  const top = Math.max(covered(chart, left, left + width) + 4, Math.min(mediaSize.height - height - 4, to.y > from.y ? to.y + 6 : to.y - height - 6));
  context.fillStyle = colors.background;
  context.beginPath();
  context.roundRect(left, top, width, height, 3);
  context.fill();
  context.stroke();
  Object.assign(context, { textAlign: "center", textBaseline: "middle" });
  lines.forEach((line, i) => {
    context.fillStyle = i ? colors.ink : color;
    context.fillText(line, left + width / 2, top + 12 + i * 16);
    context.font = "12px system-ui, sans-serif";
  });
}

function paint(scope: Scope, span: NonNullable<State["span"]>, colors: ChartColors) {
  const { context } = scope, { face, from, to } = span, a = placeOf(face, from), b = placeOf(face, to);
  if (!a || !b) return;
  const { rises, lines } = measured(span, face.bars()), color = rises ? colors.up : colors.down;
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  context.save();
  Object.assign(context, { fillStyle: `${color}24`, strokeStyle: color, lineWidth: 1 });
  context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  arrow(context, { x: middle.x, y: a.y }, { x: middle.x, y: b.y });
  arrow(context, { x: a.x, y: middle.y }, { x: b.x, y: middle.y });
  write(scope, lines, [a, b], { color, colors, chart: face.chart });
  context.restore();
}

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
  const redraws: (() => void)[] = [];
  function set(next: State | null) {
    if (next === state) return;
    state = next;
    say(state);
    for (const redraw of redraws) redraw();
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
      redraws.push(overlay(face.series, (scope) => { const now = span(); if (now) paint(scope, now, colors); }, "top", undefined, marksOn(face, span, colors)));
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
