// The indicators' lines: over the prices, or in panes of their own between the volume and the figures.
import { LineSeries, MismatchDirection, type AutoscaleInfo, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { isPlain, plainLabel, plainLine, type Candle, type Indicator, type Line } from "../shared/lines.ts";
import type { Timeframe } from "../shared/series.ts";
import type { Bar } from "../shared/types.ts";
import { beginIfGone, loadLater } from "./build.ts";
import type { Own } from "./chart-colours.ts";
import { el, price } from "./format.ts";
import { colourOf, swatch } from "./line-colours.ts";
import { nearest } from "./near.ts";

/** Prices and volume come first. */
const FIRST_PANE = 2;

type Series = ISeriesApi<"Line"> | ISeriesApi<"Histogram">;
/** All bars and the time of each, from which on they're drawn, and the stock's days. */
export interface Drawing { bars: readonly Candle[]; times: readonly (Time | string)[]; from: number; timeframe: Timeframe | ""; days: readonly Bar[] }
interface Spot { x: number; y: number }
type Colors = { text: string } & Pick<Own, "short" | "long">;
/** `early`: drawn before it could be worked out. */
interface Drawn { indicator: Indicator; lines: Line[]; series: Series[]; early: boolean }

/** All there is to know of the others than the plain averages, which are only loaded once somebody has one. Until then its strip stands empty. */
let others: typeof import("./other-lines.ts") | null = null;
/** Whether something has come with it, because one of these asks for it. */
export async function loadOthers(chosen: readonly Indicator[]): Promise<boolean> {
  if (chosen.every(isPlain)) return false;
  const came = !others;
  others ??= (await loadLater()).lines;
  return await others.loadMore(chosen).catch(beginIfGone) || came;
}
/** Whether it can't be worked out: not yet, or because only a newer page knows it. */
const early = (indicator: Indicator) => !isPlain(indicator) && !others?.canDraw(indicator);

/**
 * What a line over the prices adds to their scale: nothing once it falls to zero or under, as wide
 * bands do. The scale is logarithmic, and would press the prices flat to reach there.
 */
export function overZero(own: () => AutoscaleInfo | null): AutoscaleInfo | null {
  const info = own();
  return info?.priceRange && info.priceRange.minValue > 0 ? info : null;
}

const QUIET = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: overZero };

/** Moves a line's value at the latest bar, where it has one. */
export function moveEnd(series: Series, time: Time | string, values: readonly (number | null)[]) {
  const value = values.at(-1);
  if (value != null) series.update({ time: time as Time, value });
}

/** Its lines in the colour and as thick as was chosen. */
function dress({ indicator, lines, series }: Drawn, colors: Colors) {
  const look = { color: colourOf(indicator, colors), lineWidth: indicator.width ?? 1 } as const;
  series.forEach((one, i) => { if (lines[i]!.as !== "columns") one.applyOptions(look); });
}

/** Whether two draw the same but for what they're worked out from. */
const isAlike = (a: Indicator, b: Indicator) => a.color === b.color && a.kind === b.kind;

/** An indicator's name and values at a bar, for the legend; nothing for a line over the prices that has none there. */
function describe({ indicator, lines, early }: Drawn, at: number, { colors, timeframe }: { colors: Colors; timeframe: Timeframe | "" }): HTMLElement[] {
  if (early) return [];
  const value = lines[0]?.values[at];
  const words = !isPlain(indicator) ? others!.wordsOf(indicator, lines, at, timeframe) : value == null ? "" : `${plainLabel(indicator, timeframe)}  ${price(value)}`;
  if (!words) return [];
  const part = el("span", "", { class: "indicator" });
  part.append(swatch(colourOf(indicator, colors)), words);
  return [part];
}

/** Those no longer chosen, or that were worked out and can't be yet, or the other way about; and all strips where they'd stand in another order, as they do after a reload. */
function leaving(drawn: readonly Drawn[], chosen: readonly Indicator[]): Drawn[] {
  const stay = drawn.filter((d) => chosen.some((i) => isAlike(i, d.indicator) && d.early === early(i)));
  const strips = stay.filter((d) => d.indicator.strip), next = chosen.filter((i) => i.strip);
  const inOrder = strips.every((d, i) => isAlike(d.indicator, next[i]!));
  return drawn.filter((d) => !stay.includes(d) || (!inOrder && strips.includes(d)));
}

function lineAt(chart: IChartApi, drawn: readonly Drawn[], { x, y }: Spot, pane: number): Indicator | null {
  const at = chart.timeScale().coordinateToLogical(x);
  const lines = at === null ? [] : drawn.flatMap(({ indicator, lines, series }) => series.flatMap((one, i) => {
    if (lines[i]!.as === "columns" || one.getPane().paneIndex() !== pane) return [];
    const value = (one.dataByIndex(at, MismatchDirection.NearestLeft) as { value?: number } | null)?.value;
    return value === undefined ? [] : [{ indicator, height: one.priceToCoordinate(value) }];
  }));
  return lines[nearest(lines.map(({ height }) => height), y)]?.indicator ?? null;
}

export function makeIndicators(chart: IChartApi, colors: Colors) {
  let drawn: Drawn[] = [];
  let hidden = 0, timeframe: Timeframe | "" = "D", times: Drawing["times"] = [];

  const dayOf = () => times.map((time) => (typeof time === "number" ? new Date(time * 1000).toISOString().slice(0, 10) : String(time)));
  const work = (indicator: Indicator, bars: readonly Candle[], days: readonly Bar[]): Line[] =>
    (isPlain(indicator) ? [plainLine(indicator, bars, timeframe)] : (!early(indicator) && others?.linesOf(indicator, bars, timeframe, timeframe === "D" ? null : { days, dayOf })) || (indicator.strip ? [{ values: [], as: "main" }] : []));

  function draw(indicator: Indicator, lines: Line[]): Drawn {
    const kept = drawn.find((d) => isAlike(d.indicator, indicator));
    if (kept) return { ...kept, indicator, lines };
    const isEarly = early(indicator), place = indicator.strip ? chart.panes().length : 0;
    const series = isPlain(indicator) || isEarly ? lines.map(() => chart.addSeries(LineSeries, QUIET, place)) : others!.addLines(chart, indicator, lines, { place, quiet: QUIET, text: colors.text });
    if (indicator.strip) {
      // New ones come last, but over the figures. A pane's own `moveTo` fails until it has been painted.
      const place = FIRST_PANE + drawn.filter((d) => d.indicator.strip).length;
      for (let at = chart.panes().length - 1; at > place; at--) chart.swapPanes(at, at - 1);
    }
    return { indicator, lines, series, early: isEarly };
  }

  return {
    /** Takes the lines off before the bars change, so that no days are left over from them. */
    clear() {
      for (const { series } of drawn) for (const one of series) one.setData([]);
    },
    /** Works everything out from all the bars, and draws it from the first that isn't hidden. */
    show({ bars, days, from, ...by }: Drawing, chosen: readonly Indicator[]) {
      ({ timeframe, times } = by);
      hidden = from;
      const gone = leaving(drawn, chosen);
      // A pane goes with its last series.
      for (const { series } of gone) for (const one of series) chart.removeSeries(one);
      drawn = drawn.filter((d) => !gone.includes(d));
      for (const indicator of chosen) {
        const next = draw(indicator, work(indicator, bars, days));
        drawn = [...drawn.filter((d) => d.indicator.color !== indicator.color), next];
        dress(next, colors);
        next.series.forEach((series, i) => {
          series.setData(next.lines[i]!.values.flatMap((value, at) => (value === null || at < hidden ? [] : [{ time: times[at] as Time, value }])));
        });
      }
    },
    /** The latest bar has moved: only the last value of each line goes with it. */
    move(bars: readonly Candle[], time: Time | string, days: readonly Bar[]) {
      for (const one of drawn) {
        one.lines = work(one.indicator, bars, days);
        one.series.forEach((series, i) => moveEnd(series, time, one.lines[i]!.values));
      }
    },
    /** The values at a bar, counted from the first one drawn. */
    describe: (place: number): HTMLElement[] => drawn.flatMap((d) => describe(d, place + hidden, { colors, timeframe })),
    /** The one whose line runs through a place on the prices or in a strip, `y` from the top of that pane. */
    at: (spot: Spot, pane = 0) => lineAt(chart, drawn, spot, pane),
  };
}

/** The average an alert can be set on, where a line is just that. In days only, as the alerts look at days. */
export function averageOf(indicator: Indicator | null): "sma50" | "sma200" | null {
  if (indicator?.kind !== "sma" || indicator.values[1]) return null;
  return indicator.values[0] === 50 ? "sma50" : indicator.values[0] === 200 ? "sma200" : null;
}

/** A double click on a line opens its settings. */
export function opensSettings(chart: IChartApi, indicators: ReturnType<typeof makeIndicators>, picker: { open(one: Indicator): void }) {
  chart.subscribeDblClick(({ point, paneIndex }) => {
    const one = point && indicators.at(point, paneIndex);
    // The browser closes what opens before it has done with the click.
    if (one) setTimeout(() => picker.open(one));
  });
}
