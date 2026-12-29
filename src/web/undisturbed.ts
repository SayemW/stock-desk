// Draws a chart anew with nothing under the pointer meanwhile.
import type { IChartApi } from "lightweight-charts";

/**
 * With the pointer on the chart, the library looks at each change of a series for the line under it, also
 * among lines whose days it has just moved, and then throws "Value is null" (their issue 2232). So the
 * pointer is taken off before the series change, and comes back after the last of them where it was.
 */
export function makeUndisturbed(chart: IChartApi) {
  const box = chart.chartElement();
  let last: MouseEvent | null = null;
  box.addEventListener("mousemove", (event) => { last = event; });
  box.addEventListener("mouseleave", () => { last = null; });

  return (draw: () => void) => {
    chart.clearCrosshairPosition();
    try {
      draw();
    } catch (error) {
      // Better no chart than parts of the stock before under this one's name.
      box.closest("#chartside")?.classList.add("none");
      throw error;
    }
    // As if it had just moved there: the library's own way to set it knows neither the room after the latest bar nor the figures.
    if (last?.target instanceof Element && last.target.isConnected) last.target.dispatchEvent(new MouseEvent("mousemove", { clientX: last.clientX, clientY: last.clientY }));
  };
}
