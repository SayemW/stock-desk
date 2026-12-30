// The colours of the lines on the chart, by the place each has among them.
import type { Indicator } from "../shared/lines.ts";
import type { Own } from "./chart-colours.ts";
import { el } from "./format.ts";

/** Those least like the chart's own lines first. The two averages that are there from the start have the chart's own. */
export const COLORS = ["#662200", "#8800cc", "#4da6ff", "#001166", "#d6408f", "#a07800", "short", "long", "#000000", "#664488"] as const;

export function colourOf({ color, paint }: Pick<Indicator, "color" | "paint">, colors: Pick<Own, "short" | "long">): string {
  const own = COLORS[color]!;
  return paint ?? (own === "short" || own === "long" ? colors[own] : own);
}
export const swatch = (colour: string) => el("i", "", { class: "swatch", style: `background:${colour}` });
