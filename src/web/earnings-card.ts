// What a mark on the chart says when one points at it, taps it or comes to it by the keyboard; and the
// mark and the box under the chart that belong together stand out together.
import type { IChartApi, MouseEventParams } from "lightweight-charts";
import { isSession } from "../shared/calendar.ts";
import type { Timeframe } from "../shared/series.ts";
import type { Bar, Period, ShownFinancials, ShownPeriod } from "../shared/types.ts";
import { barFrom } from "./chart-marks.ts";
import { HEIGHT, type EarningsMark, type makeEarningsMarks } from "./earnings-marks.ts";
import { changeText, epsTitle, markOf } from "./eps-mark.ts";
import { cellsOf, yearBefore, type makeFiguresStrip } from "./figures-strip.ts";
import { dayText, direction, el, month, signed } from "./format.ts";

export interface CardLine { text: string; change?: string; way?: number | null; faint?: true }
export interface Card { title: string; day: string; lines: CardLine[] }

const FROM_RELEASE = "From the press release, until SEC's data has the report";

/** The results of one quarter, in words. `next` is the day the following ones are expected. */
export function reported(q: ShownPeriod, all: readonly Period[], currency = "", next: string | null = null): Card {
  const after = next && `Next expected about ${dayText(next)}`;
  const faint = (...texts: (string | null)[]) => texts.flatMap((text): CardLine[] => (text ? [{ text, faint: true }] : []));
  const said = { title: "Earnings reported", day: dayText(q.announced!) }, quarter = { text: `Quarter ended ${month(q.end)}` };
  if (q.awaited) return { ...said, lines: [quarter, { text: "Figures to follow, once SEC's data has the quarterly report" }, ...faint(after)] };
  const [eps, sales] = cellsOf(q, yearBefore(all, q)), unit = currency && ` ${currency}`;
  const line = (name: string, { now, then }: NonNullable<typeof eps>, change: number | null, after = ""): CardLine =>
    ({ text: `${name}${unit} ${now}${then && ` ${then}`}`, ...(change !== null && { change: signed(change) + after, way: change }) });
  const more = q.adjusted ? epsTitle(q) : q.epsEstimated ? "~ Our estimate, from the profit and the number of shares" : "";
  return {
    ...said,
    lines: [
      quarter,
      line("EPS", eps!, q.epsChange, q.epsFromLoss ? " from a loss" : ""), line("Sales", sales!, q.salesChange),
      ...faint(more, q.fromRelease ? FROM_RELEASE : null, after),
    ],
  };
}

export const awaited = (day: string): Card =>
  ({ title: "Earnings expected", day: `about ${dayText(day)}`, lines: [{ text: "Our estimate from last year's day, not from the company", faint: true }] });

const DAY = 86_400_000;
/** How many bars after the latest one a later day stands. */
export function barsAhead(last: string, day: string, timeframe: Timeframe): number {
  const days = Math.round((Date.parse(day) - Date.parse(last)) / DAY);
  if (timeframe === "W") return Math.max(1, Math.round(days / 7));
  if (timeframe === "M") return Math.max(1, (Number(day.slice(0, 4)) - Number(last.slice(0, 4))) * 12 + Number(day.slice(5, 7)) - Number(last.slice(5, 7)));
  return Math.max(1, Array.from({ length: Math.max(0, days) }, (_, i) => new Date(Date.parse(last) + (i + 1) * DAY).toISOString().slice(0, 10)).filter(isSession).length);
}

/** Each announcement goes on the first bar on or after its day, and one still to come after the last. */
export function marksOf(figures: ShownFinancials | null, bars: readonly Bar[], timeframe: Timeframe, expected: string | null): (EarningsMark & { card: Card })[] {
  const all = figures?.quarters ?? [], last = bars.at(-1);
  const known = all.flatMap((q) => {
    const bar = q.announced ? barFrom(bars, q.announced) : undefined;
    return bar ? [{ time: bar.time, end: q.end, q }] : [];
  });
  const marks = known.map(({ q, ...mark }, i) => ({
    ...mark, text: q.awaited ? "EPS to follow" : q.epsChange === null ? "EPS" : `EPS ${markOf(q)}${changeText(q)}`, card: reported(q, all, figures?.currency, i === known.length - 1 ? expected : null),
  }));
  return last && expected ? [...marks, { time: last.time, ahead: barsAhead(last.time, expected, timeframe), text: "", end: "", card: awaited(expected) }] : marks;
}

function fill(box: HTMLElement, { title, day, lines }: Card) {
  const head = el("div");
  head.append(el("b", title), ` · ${day}`);
  box.replaceChildren(head, ...lines.map(({ text, change, way = null, faint }) => {
    const line = el("div", text, faint ? { class: "faint" } : {});
    if (change) line.append(", ", el("b", change, { class: direction(way) }));
    return line;
  }));
}

interface Parts {
  chart: IChartApi;
  /** The chart's own element. */
  place: HTMLElement;
  marks: ReturnType<typeof makeEarningsMarks>;
  strip: ReturnType<typeof makeFiguresStrip>;
  /** Whether a drawing is being made, which has the pointer. */
  busy: () => boolean;
}

/** The arrow keys go from mark to mark while `on` has the focus, and Escape leaves it. */
function takeKeys(on: HTMLElement, { begin, step, end }: { begin: () => void; step: (by: number) => void; end: () => void }) {
  on.addEventListener("focus", begin);
  on.addEventListener("blur", end);
  on.addEventListener("keydown", (event) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, Escape: 0 }[event.key];
    if (by === undefined) return;
    // Used up here, or it would do something to the page.
    event.preventDefault();
    if (by) step(by);
    else on.blur();
  });
}

/** The card itself, over the chart: `put` sets it just above the marks, in the middle over `x` where that fits. */
function makeBox(place: HTMLElement) {
  const box = el("div", "", { id: "earnings-card", role: "status", hidden: "" });
  place.after(box);
  return {
    say(card: Card) {
      fill(box, card);
      box.hidden = false;
    },
    put(x: number, bottom: number) {
      box.style.top = `${Math.max(2, bottom - 6 - box.offsetHeight)}px`;
      box.style.left = `${Math.max(4, Math.min(place.clientWidth - box.offsetWidth - 4, x - box.offsetWidth / 2))}px`;
    },
    hide() { box.hidden = true; },
  };
}

type Mark = ReturnType<typeof marksOf>[number];

/** The mark whose card is open, if one is. `top` says where the marks' strip begins. */
function makeOpen({ place, marks, strip }: Pick<Parts, "place" | "marks" | "strip">, top: () => number) {
  const box = makeBox(place);
  let open: Mark | null = null;

  function close() {
    if (!open) return;
    open = null;
    box.hide();
    marks.light(() => false);
    strip.light(null);
  }
  /** Over its mark, which moves with the bars. */
  function put() {
    const at = open && marks.seen().find((p) => p.mark === open);
    if (at) box.put(at.x, top());
    else close();
  }
  return {
    now: () => open,
    show(mark: Mark) {
      if (mark === open) return;
      open = mark;
      box.say(mark.card);
      put();
      marks.light((m) => m === mark);
      strip.light(mark.end || null);
    },
    /** Goes over to the same mark among newer ones, if it still says the same. */
    renew(next: readonly Mark[]) {
      const same = open && next.find((m) => m.end === open!.end && JSON.stringify(m.card) === JSON.stringify(open!.card));
      if (!same) return close();
      open = same;
      marks.light((m) => m === same);
    },
    put, close,
  };
}

export function makeEarningsCard(parts: Parts) {
  const { chart, place, marks, strip, busy } = parts;
  const high = () => chart.panes()[0]?.getHeight() ?? 0, top = () => place.offsetTop + high() - HEIGHT;
  const open = makeOpen(parts, top);
  const keys = el("div", "", { id: "earnings-keys", tabindex: "0", role: "group", "aria-label": "Earnings on the chart. Left and right arrow for the others" });
  place.after(keys);

  function pointed({ point, paneIndex }: MouseEventParams) {
    const inStrip = point && (paneIndex ?? 0) === 0 && point.y >= high() - HEIGHT - 2;
    const found = inStrip && !busy() ? marks.at(point.x) : undefined;
    if (found) open.show(found.mark as Mark);
    else if (document.activeElement !== keys) open.close();
  }
  chart.subscribeCrosshairMove(pointed);
  chart.subscribeClick(pointed);
  // Once the marks are drawn at their new places.
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => open.now() && requestAnimationFrame(open.put));
  strip.whenPointed((from, to) => {
    if (!open.now()) marks.light((m) => to !== null && m.end !== "" && m.end <= to && (from === null || m.end > from));
  });

  takeKeys(keys, {
    begin() {
      keys.style.top = `${top()}px`;
      const seen = marks.seen(), newest = seen.findLast((p) => p.mark.end) ?? seen.at(-1);
      if (newest) open.show(newest.mark as Mark);
    },
    step(by) {
      const seen = marks.seen(), next = seen[seen.findIndex((p) => p.mark === open.now()) + by];
      if (next) open.show(next.mark as Mark);
    },
    end: open.close,
  });

  return {
    /** The marks of another stock, or newer ones of this. */
    show(next: Mark[]) {
      open.renew(next);
      marks.show(next);
    },
    close: open.close,
  };
}
