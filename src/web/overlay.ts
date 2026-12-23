// Our own drawing on top of a chart series, in the pixels of its pane.
import type { ISeriesApi, ISeriesPrimitive, PrimitiveHoveredItem, SeriesType, Time } from "lightweight-charts";

export interface Scope {
  context: CanvasRenderingContext2D;
  mediaSize: { width: number; height: number };
}

/**
 * Has `paint` called whenever the pane is drawn; gives back a function that asks for a redraw. `hit` says
 * what of it is under the pointer, for its cursor, and `axes` what is marked on the scales beside it.
 */
export function overlay<T extends SeriesType>(series: ISeriesApi<T>, paint: (scope: Scope) => void, zOrder: "bottom" | "normal" | "top" = "normal", hit?: (x: number, y: number) => PrimitiveHoveredItem | null, axes?: Pick<ISeriesPrimitive<Time>, "priceAxisViews" | "timeAxisViews">): () => void {
  let redraw = () => {};
  const renderer = { draw: (target: { useMediaCoordinateSpace(paint: (scope: Scope) => void): void }) => target.useMediaCoordinateSpace(paint) };
  // One list for good: the library takes a new one as a change.
  const views = [{ zOrder: () => zOrder, renderer: () => renderer }];
  const primitive: ISeriesPrimitive<Time> = {
    attached: ({ requestUpdate }) => (redraw = requestUpdate),
    paneViews: () => views,
    ...(hit && { hitTest: hit }),
    ...axes,
  };
  series.attachPrimitive(primitive);
  return () => redraw();
}
