// How the lines beside the plain averages are drawn and written: only loaded once somebody has one, with what works them out.
import { HistogramSeries, LineSeries, LineStyle, PriceScaleMode, type IChartApi, type ISeriesApi, type SeriesPartialOptionsMap } from "lightweight-charts";
import { formOf, kindOf, labelOf } from "../shared/indicators.ts";
import type { Indicator, Line } from "../shared/lines.ts";
import type { Timeframe } from "../shared/series.ts";
import { amount, price } from "./format.ts";

export { canDraw, linesOf, loadMore } from "../shared/indicators.ts";

const DOTS = { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 };
const COLUMNS = "#b9bbc2";

/** The pane, what every line has, and the colour of the marks. */
interface Where { place: number; quiet: SeriesPartialOptionsMap["Line"]; text: string }
type Series = ISeriesApi<"Line"> | ISeriesApi<"Histogram">;

/** As a volume from a thousand on, and with three digits under it: what differs a thousandfold from stock to stock has no number of decimals that fits all. */
export function threeDigits(x: number): string {
  const size = Math.abs(x);
  return size >= 1000 ? amount(x) : x.toFixed(size ? Math.min(6, Math.max(0, 2 - Math.floor(Math.log10(size)))) : 0);
}
const formatOf = (digits: number | "amount" | "three"): SeriesPartialOptionsMap["Line"]["priceFormat"] =>
  (digits === "amount" ? { type: "volume" } : digits === "three" ? { type: "custom", formatter: threeDigits, minMove: 0.001 } : { type: "price", precision: digits, minMove: 10 ** -digits });

/** The strip's own scale: the chart's is logarithmic, which has no zero. Some kinds always show all of theirs. */
function setScale(all: readonly Series[], indicator: Indicator, color: string) {
  const [first] = all, { scale, marks = [] } = kindOf(indicator.kind)!, { digits } = formOf(indicator);
  first!.priceScale().applyOptions({ mode: PriceScaleMode.Normal, scaleMargins: { top: 0.1, bottom: 0.1 } });
  for (const one of all) {
    if (scale) one.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: scale[0], maxValue: scale[1] } }) });
    if (digits !== undefined) one.applyOptions({ priceFormat: formatOf(digits)! });
  }
  for (const at of marks) first!.createPriceLine({ price: at, color, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: "" });
}

/** A series for each line, The first beside the main one is dashed, a second one dotted. */
export function addLines(chart: IChartApi, indicator: Indicator, lines: readonly Line[], { place, quiet, text }: Where): Series[] {
  const { strip } = indicator, sides = lines.filter(({ as }) => as === "side");
  const all = lines.map((line): Series => {
    const { as } = line, plain = strip ? { ...quiet, autoscaleInfoProvider: undefined } : quiet;
    if (as === "columns") return chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, color: COLUMNS }, place);
    return chart.addSeries(LineSeries, {
      ...plain, lineStyle: [LineStyle.Solid, LineStyle.Dashed, LineStyle.Dotted][sides.indexOf(line) + 1]!, ...(as === "dots" && DOTS), lastValueVisible: !!strip && as === "main",
    }, place);
  });
  if (strip) setScale(all, indicator, text);
  return all;
}

/** An indicator's name and values at a bar, for the legend; nothing for a line over the prices that has none there. */
export function wordsOf(indicator: Indicator, lines: readonly Line[], at: number, timeframe: Timeframe | ""): string {
  const { digits, unit } = formOf(indicator);
  const written = (value: number) => (digits === undefined ? price(value) : digits === "amount" ? amount(value) : digits === "three" ? threeDigits(value) : value.toFixed(digits));
  // What is just under zero isn't "-0.00".
  const show = (value: number | null | undefined) => (value == null ? "—" : written(value).replace(/^-(?=[0.]+$)/, "") + unit);
  // Columns say nothing of their own beside a line.
  const said = lines.filter((line) => line.as !== "columns"), values = (said.length ? said : lines).map((line) => line.values[at]);
  return !indicator.strip && values.every((value) => value == null) ? "" : `${labelOf(indicator, timeframe)}  ${values.map(show).join(" / ")}`;
}
