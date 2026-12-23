// The box of a measurement and the words over it. Fetched later: nobody measures the moment the page opens.
import type { IChartApi } from "lightweight-charts";
import { percentChange } from "../shared/series.ts";
import { hasVolume } from "../shared/volume.ts";
import type { ChartColors } from "./chart-colours.ts";
import { underTools } from "./chart-heights.ts";
import { amount, moved, signed } from "./format.ts";
import { placeOf, seconds, type Measurable, type Point, type Span, type Spot, type When } from "./measure.ts";
import type { Scope } from "./overlay.ts";

const MINUTE = 60, HOUR = 3600, DAY = 86_400;

const many = (count: number, what: string) => `${count} ${what}${Math.abs(count) === 1 ? "" : "s"}`;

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
      `${moved(change, from.price)} (${signed(percentChange(to.price, from.price))})`,
      `${many(count, "bar")}, ${timeText(from.time, to.time)}`,
      ...(count ? [`Volume ${crossed.every(hasVolume) ? amount(crossed.reduce((sum, bar) => sum + bar.volume, 0)) : "not known"}`] : []),
    ],
  };
}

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

/** Draws it on the chart. */
export function paintMeasured(scope: Scope, span: Span, colors: ChartColors) {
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
