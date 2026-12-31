// The ruler's button, and its place before all else that listens on a chart. Measuring itself (measure.ts) is loaded later.
import { loadLater } from "./build.ts";
import type { ChartColors } from "./chart-colours.ts";
import { el } from "./format.ts";
import { iconButton } from "./icons.ts";
import type { Face, makeMeasure } from "./measure.ts";

export type Listen = (event: Event) => void;
const HEARD = ["pointerdown", "pointermove", "pointerup", "pointercancel", "mousedown", "touchstart", "touchmove", "wheel"];

/** The button, and measuring on every chart given to `over`. */
export function makeRuler(box: HTMLElement, colors: ChartColors) {
  const button = iconButton("ruler", "Measure: click two points, or drag. On the chart, Shift and a click does the same"), hint = el("span", "", { role: "status" });
  const faces: [Face, (listen: Listen) => void][] = [];
  let measure: ReturnType<typeof makeMeasure> | null = null;
  box.append(hint, button);
  button.setAttribute("aria-pressed", "false");
  const load = () => loadLater().then((later) => {
    if (measure) return;
    measure = later.makeMeasure({ button, hint }, colors);
    for (const [face, hear] of faces) hear(measure.over(face));
  });
  button.onclick = () => { if (measure) measure.press(); else load().then(() => measure!.press(), () => {}); };
  return {
    load,
    end: () => measure?.end(),
    inHand: () => !!measure?.inHand(),
    /** Has to come before whatever else listens to a press on this chart. */
    over(face: Face) {
      let listen: Listen | null = null;
      const hear = (next: Listen) => { listen = next; };
      for (const type of HEARD) face.chart.chartElement().addEventListener(type, (event) => {
        if (listen) listen(event);
        // Sooner than the page would by itself, for the click that comes next.
        else if ((event as PointerEvent).shiftKey) load().catch(() => {});
      }, { capture: true, passive: false });
      if (measure) hear(measure.over(face));
      else faces.push([face, hear]);
    },
  };
}
