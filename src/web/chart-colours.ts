// The chart's colours: ours, and those that can be changed over the chart, which are kept. The two averages' are changed with their lines.
import { loadLater } from "./build.ts";
import { el } from "./format.ts";
import { iconButton } from "./icons.ts";
import { own } from "./keep.ts";
import { opensUnder, putUnder } from "./menu.ts";
import { rearranged } from "./parts.ts";

/**
 * Told apart by eyes that don't see all colours, too: test/chart-colours.test.ts measures it. Change
 * one and the others may have to follow.
 */
export const OURS = { up: "#00705e", down: "#d60007", short: "#1d87cd", long: "#4c1698", strength: "#e27832" };
export type Own = typeof OURS;
export const BACKGROUND = "#ffffff";
/** The S&P 500: the faintest line, but still one. */
export const MARKET = "#b4b8bf";

const KEYS = Object.keys(OURS) as (keyof Own)[];
const KEPT = "chart-colours";

/** The colours kept from an earlier visit; ours for any that isn't right. */
export function readColours(text: string | null): Own {
  let kept: Partial<Record<string, unknown>> = {};
  try { kept = (JSON.parse(text ?? "null") ?? {}) as typeof kept; }
  catch { /* Ours, then. */ }
  return Object.fromEntries(KEYS.map((key) => [key, /^#[0-9a-f]{6}$/i.test(String(kept[key])) ? kept[key] : OURS[key]])) as Own;
}

export function chartColors() {
  const page = getComputedStyle(document.documentElement);
  const color = (name: string) => page.getPropertyValue(name).trim();
  return {
    ...readColours(own.getItem(KEPT)),
    background: BACKGROUND, market: MARKET, grid: "#f4f5f6",
    text: color("--dim"), ink: color("--ink"), border: color("--line"), pick: color("--pick"), base: "#7a7f1f", alert: "#a15c00",
  };
}
export type ChartColors = ReturnType<typeof chartColors>;

/** The button, and what it opens: colour-menu.ts. `colors` themselves are changed, then `changed` is called. */
export function makeColourPicker(box: HTMLElement, colors: ChartColors, changed: () => void) {
  const button = iconButton("colours", "Colours");
  const list = el("div", "", { class: "indicators colours", role: "dialog", "aria-label": "The chart's colours" });
  function choose(next: Partial<Own>) {
    Object.assign(colors, next);
    own.setItem(KEPT, JSON.stringify(Object.fromEntries(KEYS.map((key) => [key, colors[key]]))));
    changed();
    rearranged();
  }
  const fill = () => {
    if (list.matches(":popover-open")) loadLater().then(({ fillColours }) => { fillColours(list, colors, choose); putUnder(button, list); }, () => {});
  };
  opensUnder(button, list);
  list.addEventListener("toggle", fill);
  own.on(KEPT, (value) => {
    choose(readColours(value));
    fill();
  });
  box.append(button, list);
}
