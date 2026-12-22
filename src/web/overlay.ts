// Our own drawing on top of a chart series, in the pixels of its pane.
import type { ISeriesApi, ISeriesPrimitive, SeriesType, Time } from "lightweight-charts";

export interface Scope {
  context: CanvasRenderingContext2D;
  mediaSize: { width: number; height: number };
}

/** Has `paint` called whenever the pane is drawn; gives back a function that asks for a redraw. */
export function overlay<T extends SeriesType>(series: ISeriesApi<T>, paint: (scope: Scope) => void, zOrder: "normal" | "top" = "normal"): () => void {
  let redraw = () => {};
  const renderer = { draw: (target: { useMediaCoordinateSpace(paint: (scope: Scope) => void): void }) => target.useMediaCoordinateSpace(paint) };
  // One list for good: the library takes a new one as a change.
  const views = [{ zOrder: () => zOrder, renderer: () => renderer }];
  const primitive: ISeriesPrimitive<Time> = {
    attached: ({ requestUpdate }) => (redraw = requestUpdate),
    paneViews: () => views,
  };
  series.attachPrimitive(primitive);
  return () => redraw();
}
