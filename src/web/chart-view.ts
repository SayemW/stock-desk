// What part of the chart is in view: how wide its bars are, and how far it's scrolled. Both stay as they
// were left, over another stock, another timeframe and a reload.
import type { IChartApi } from "lightweight-charts";
import { own } from "./keep.ts";

/** Bars in view on the first visit, and the empty ones after the latest. */
const BARS = 250;
const GAP = 10;
/** One width for days, weeks, months and minutes. */
const WIDTH = "bar-width";

/** The bars' width in pixels, and how many bars the right edge is past the latest: under zero, the latest is out of view. */
interface View { width: number; past: number }

function stored(key: string): number | null {
  const value = Number.parseFloat(own.getItem(key) ?? "");
  return Number.isFinite(value) ? value : null;
}

/** Where to look on a stock with `count` bars, `room` of which fit: scrolled back past its first, it would show nothing. */
export const within = (past: number, count: number, room: number) => (past >= 0 ? past : Math.max(past, Math.min(GAP, room - count)));

/** The same place on other bars, by their times; at the latest it stays at the latest. */
export function pastOn<T extends string | number>(past: number, from: readonly T[], to: readonly T[]): number {
  if (past >= 0 || !from.length) return past;
  const time = from[Math.max(0, from.length - 1 + Math.round(past))]!;
  const at = to.findIndex((other) => other >= time);
  return at < 0 ? 0 : at + 1 - to.length;
}

const same = (a: View, b: View) => Math.abs(a.width - b.width) < 0.001 && Math.abs(a.past - b.past) < 0.001;

export class ChartView {
  #chart: IChartApi;
  /** Where the scroll is stored. */
  #key: string;
  #past: number;
  /** Where the chart was last seen, to tell when the user moves it. */
  #seen: View | null = null;
  /** The number of the last move asked for, until the library has made it. */
  #coming = 0;
  #moves = 0;
  #busy = false;

  constructor(chart: IChartApi, key: string) {
    this.#chart = chart;
    this.#key = key;
    this.#past = stored(key) ?? GAP;
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.#keep());
  }

  /** Whether the chart is still to move where it was asked to. */
  get coming() {
    return this.#coming > 0;
  }

  #now = (): View => ({ width: this.#chart.timeScale().options().barSpacing, past: this.#chart.timeScale().scrollPosition() });

  #keep() {
    if (this.#coming || this.#busy || !this.#seen) return;
    const now = this.#now();
    if (same(now, this.#seen)) return;
    this.#seen = now;
    this.#past = now.past;
    this.#store(now.width);
  }

  #store(width: number) {
    own.setItem(WIDTH, String(width));
    own.setItem(this.#key, String(this.#past));
  }

  /** Nothing that `work` does to the view counts as the user's. */
  aside<T>(work: () => T): T {
    this.#busy = true;
    try {
      return work();
    } finally {
      this.#busy = false;
    }
  }

  /** The place stays when the bars become others, as with another timeframe. */
  onto<T extends string | number>(from: readonly T[], to: readonly T[]) {
    this.#past = pastOn(this.#past, from, to);
    own.setItem(this.#key, String(this.#past));
  }

  /** So many new bars came: the latest stays in view if it was, or else the old ones don't move. */
  grow(by: number) {
    if (this.#past < 0) this.#past -= by;
  }

  /** To be called before the bars change, which can move the view; from then until `look` has moved it, nothing counts. */
  leave() {
    this.#coming = ++this.#moves;
  }

  /** Looks at the kept place on a stock with `count` bars. The library moves on the next frame; then `done` is called. */
  look(count: number, done = () => {}) {
    const scale = this.#chart.timeScale(), width = stored(WIDTH);
    if (width) {
      const room = (scale.width() || this.#chart.chartElement().clientWidth) / width;
      scale.applyOptions({ barSpacing: width });
      scale.scrollToPosition(within(this.#past, count, room), false);
    } else {
      const last = this.#chart.panes()[0]!.getSeries()[0]!.data().length - 1;
      scale.setVisibleLogicalRange({ from: last - BARS, to: last + GAP });
    }
    this.leave();
    const move = this.#coming;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.#coming !== move) return;
      this.#coming = 0;
      this.#seen = this.#now();
      if (!width) this.#store(this.#seen.width);
      done();
    }));
  }
}
