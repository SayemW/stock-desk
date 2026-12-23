// A stand-in for the chart, to see what an overlay writes and where.
import type { IChartApi, ISeriesApi, ISeriesPrimitive, Time } from "lightweight-charts";

type Draw = (scope: { context: unknown; mediaSize: { width: number; height: number } }) => void;

/** `x` gives a day's place across; a price's place down is the price itself. */
export function fakeChart(x: Record<string, number>, textWidth: number) {
  let primitive: ISeriesPrimitive<Time> | undefined;
  const texts: { text: string; x: number; y: number }[] = [];
  const dots: number[] = [];
  const context = {
    measureText: () => ({ width: textWidth }),
    fillText: (text: string, x: number, y: number) => texts.push({ text, x, y }),
    arc: (x: number) => dots.push(x),
    fillRect() {}, beginPath() {}, fill() {}, stroke() {},
  };
  return {
    chart: { timeScale: () => ({ timeToCoordinate: (time: string) => x[time] ?? null, options: () => ({ barSpacing: 10 }) }) } as unknown as IChartApi,
    series: {
      attachPrimitive: (p: ISeriesPrimitive<Time>) => (primitive = p),
      priceToCoordinate: (price: number) => price,
    } as unknown as ISeriesApi<"Bar">,
    texts,
    dots,
    /** Draws a pane 300 wide and 200 high. */
    draw() {
      const target = { useMediaCoordinateSpace: (draw: Draw) => draw({ context, mediaSize: { width: 300, height: 200 } }) };
      primitive!.paneViews!()[0]!.renderer()!.draw(target as never);
    },
  };
}
