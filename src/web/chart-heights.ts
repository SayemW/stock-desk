// How the chart's height is shared out: the prices keep the room. Where it gets low, the quarters'
// figures go first, then the volume. The line between prices and volume stays where it was dragged.
import type { IChartApi, IPaneApi, Time } from "lightweight-charts";
import { own } from "./keep.ts";

/** A heading and three rows of figures. */
export const STRIP = 62;
/** The least the prices have before something else goes. */
const LEAST = 190;
/** Of prices and volume together: the volume's usual part, and an indicator's beside them. */
const USUAL = 0.2;
/** Too low to be seen; the library has no pane without a height. */
const GONE = 0.01;
const KEPT = "volume-share";

export interface Asked {
  /** Whether there are figures to show. */
  strip: boolean;
  /** The volume's part of what it has together with the prices. */
  share: number;
  /** The indicators' panes, each as a part of prices and volume together. */
  others: readonly number[];
}

/** The panes' heights in pixels, for so many in all. */
export function heights(total: number, { strip, share, others }: Asked) {
  const parts = 1 + others.reduce((sum, part) => sum + part, 0);
  const tried = ([withStrip, withVolume]: readonly [boolean, boolean]) => {
    const own = withStrip ? STRIP : GONE, both = (total - own) / parts;
    const volume = withVolume ? both * share : GONE;
    return { prices: both - volume, volume, others: others.map((part) => part * both), strip: own };
  };
  const steps = ([[strip, true], [false, true], [false, false]] as const).map(tried);
  return steps.find(({ prices }) => prices >= LEAST) ?? steps.at(-1)!;
}

export function shareOf(text: string | null): number {
  const share = Number.parseFloat(text ?? "");
  return share >= 0.05 && share <= 0.8 ? share : USUAL;
}

/** A price written over a bar. */
const LABEL = 14;
/** The S&P 500's name over its line. */
const NAME = 20;

/** How far the row of tools reaches down over the chart, in pixels. */
export function underTools(chart: IChartApi): number {
  const row = document.querySelector("#charttools")?.getBoundingClientRect();
  return row ? Math.max(0, row.bottom - chart.chartElement().getBoundingClientRect().top) : 0;
}

/** What the prices, and the S&P 500 above them, leave free at the top for the tools: parts of the height. */
export function topRoom(prices: number, tools: number) {
  const part = (pixels: number, usual: number) => Math.min(0.4, Math.max(usual, pixels / prices));
  return { bars: part(tools + LABEL, 0.15), index: part(tools + NAME, 0.05) };
}

/** How high strips were left, by their indicator: each as a part of prices and volume together. */
const KEPT_STRIPS = "strip-heights";
function leftHeights(): Partial<Record<string, number>> {
  try { return (JSON.parse(own.getItem(KEPT_STRIPS) ?? "null") ?? {}) as object; }
  catch { return {}; }
}

/** What became of the prices and the volume. */
export interface Fitted { prices: number; volume: boolean }

type Pane = IPaneApi<Time>;

/**
 * Prices and volume are the first two panes, and the indicators' come next, which `strips` names; `strip` gives the figures' one, where there is one.
 * `fitted` is called when the prices have another height, or the volume goes or comes.
 */
export function keepHeights(chart: IChartApi, fitted: (now: Fitted) => void, strips: () => string[], strip: () => Pane | null = () => null) {
  let told = "";
  let set: number[] = [];
  // From the chart's own height: the panes only follow it a frame later or two. Between them are lines of a pixel.
  const total = (panes: readonly Pane[]) => Math.max(0, chart.chartElement().clientHeight - chart.timeScale().height() - (panes.length - 1));
  const between = (panes: readonly Pane[]) => panes.slice(2).filter((pane) => pane !== strip());

  function fit() {
    const panes = chart.panes(), high = total(panes);
    if (panes.length < 2 || !high) return;
    const middle = between(panes), names = strips(), left = leftHeights(), others = middle.map((_, i) => left[names[i]!] ?? USUAL);
    const wanted = heights(high, { strip: strip() !== null, share: shareOf(own.getItem(KEPT)), others });
    set = panes.map((pane, i) => (i === 0 ? wanted.prices : i === 1 ? wanted.volume : pane === strip() ? wanted.strip : wanted.others[middle.indexOf(pane)]!));
    panes.forEach((pane, i) => { if (Math.abs(pane.getStretchFactor() - set[i]!) > 0.001) pane.setStretchFactor(set[i]!); });
    const now = { prices: Math.round(wanted.prices), volume: wanted.volume > GONE };
    if (told === JSON.stringify(now)) return;
    told = JSON.stringify(now);
    fitted(now);
  }

  /** A line between two panes was dragged, if they are no longer as high as they were made. */
  function dragged() {
    const panes = chart.panes(), high = total(panes);
    const made = set.reduce((sum, height) => sum + height, 0);
    if (!high || panes.length !== set.length || Math.abs(made - high) > 3) return;
    const now = panes.map((pane) => pane.getHeight());
    if (now.every((height, i) => Math.abs(height - set[i]!) <= 3)) return;
    const both = now[0]! + now[1]!;
    // Of a volume that has gone there's nothing to keep.
    if (set[1]! > 1) own.setItem(KEPT, String(now[1]! / both));
    const names = strips(), strip = between(panes).map((pane, i) => [names[i], Number((pane.getHeight() / both).toFixed(4))]);
    if (strip.length) own.setItem(KEPT_STRIPS, JSON.stringify({ ...leftHeights(), ...Object.fromEntries(strip) as object }));
    fit();
  }

  const soon = () => requestAnimationFrame(fit);
  new ResizeObserver(soon).observe(chart.chartElement());
  let pressed = false;
  chart.chartElement().addEventListener("pointerdown", () => { pressed = true; });
  window.addEventListener("pointerup", () => {
    if (pressed) requestAnimationFrame(dragged);
    pressed = false;
  });
  return {
    /** To be called when panes have come or gone. */
    soon,
    /** For a chart that has its new size already. */
    now: fit,
  };
}
