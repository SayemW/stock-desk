// A picture of a chart for paper: at a size of its own, black on white, showing the same bars as the screen.
// Only printing needs it, so it comes with that (later.ts), and is handed to the charts.
import type { IChartApi } from "lightweight-charts";
import type { ChartColors } from "./chart-colours.ts";

/** About the shape of a sheet on its side, less the header. The text comes out at some 7 points. */
const WIDTH = 1300, HEIGHT = 790;

/** What to add to a colour, "#rrggbb", to get white. */
export const upToWhite = (color: string) => `#${(0xffffff - parseInt(color.slice(1), 16)).toString(16).padStart(6, "0")}`;

/**
 * The picture with the page's background turned white, also behind labels; hardly any other colour
 * changes. It's a new canvas, as browsers print whatever was drawn past the edge of the library's own.
 */
function whitened(picture: HTMLCanvasElement, background: string): HTMLCanvasElement {
  const { width, height } = picture;
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d")!;
  context.drawImage(picture, 0, 0);
  context.globalCompositeOperation = "color-dodge";
  context.fillStyle = upToWhite(background);
  context.fillRect(0, 0, width, height);
  return canvas;
}

/** What printing hands to a chart. */
export interface OnPaper { holdSize: typeof holdSize; pictureOf: typeof pictureOf }

/** Keeps a chart as large as it is: while the page is printed its place is gone, and the view would be lost. */
export function holdSize(chart: IChartApi, hold: boolean) {
  chart.applyOptions({ autoSize: !hold });
  // The library leaves its box at a fixed size, and cuts the chart off there.
  if (!hold) Object.assign(chart.chartElement().style, { width: "100%", height: "100%" });
}

/**
 * For a chart whose size is held. Done at once, before the screen is drawn again, so that nobody sees
 * it. `resized` is called at each new size.
 */
export function pictureOf(chart: IChartApi, colors: ChartColors, resized = () => {}): HTMLCanvasElement {
  const box = chart.chartElement().parentElement!, time = chart.timeScale();
  // Measured first, as at the size of paper the page may get scrollbars.
  const own = { width: box.clientWidth, height: box.clientHeight };
  const { barSpacing } = time.options(), width = time.width();
  // Resizing also draws whatever is still waiting. The library must have drawn a new bar spacing before
  // it's asked for a picture, or it never comes back.
  const resize = (to: { width: number; height: number }) => {
    chart.resize(to.width, to.height, true);
    resized();
  };
  chart.applyOptions({ layout: { textColor: "#000000" } });
  // Only now is it known how much of the width the prices' axis takes. The same bars are made to fill the rest.
  resize({ width: WIDTH, height: HEIGHT - 2 });
  time.applyOptions({ barSpacing: (barSpacing * time.width()) / width });
  resize({ width: WIDTH, height: HEIGHT });
  // The first picture puts the strip at its height.
  chart.takeScreenshot();
  const picture = chart.takeScreenshot(true);
  chart.applyOptions({ layout: { textColor: colors.text } });
  time.applyOptions({ barSpacing });
  resize(own);
  return whitened(picture, colors.background);
}
