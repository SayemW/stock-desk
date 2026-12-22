// The chart's colours: ours, and the five that can be changed over the chart, which are kept.
import { el } from "./format.ts";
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
const NAMES: Record<keyof Own, string> = {
  up: "Rising bars", down: "Falling bars", short: "Shorter average", long: "Longer average", strength: "Strength against the S&P 500",
};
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
    ...readColours(localStorage.getItem(KEPT)),
    background: BACKGROUND, market: MARKET, grid: "#f4f5f6",
    text: color("--dim"), ink: color("--ink"), border: color("--line"), base: "#7a7f1f",
  };
}
export type ChartColors = ReturnType<typeof chartColors>;

/** The settings: the button and what it opens. `colors` themselves are changed, then `changed` is called. */
export function makeColourPicker(box: HTMLElement, colors: ChartColors, changed: () => void) {
  const button = el("button", "Colours", { type: "button", title: "The chart's colours" });
  const list = el("div", "", { class: "indicators colours", popover: "auto", role: "dialog", "aria-label": "The chart's colours" });
  function choose(next: Partial<Own>) {
    Object.assign(colors, next);
    localStorage.setItem(KEPT, JSON.stringify(Object.fromEntries(KEYS.map((key) => [key, colors[key]]))));
    changed();
    rearranged();
  }
  const inputs = KEYS.map((key) => {
    const input = el("input", "", { type: "color" });
    input.oninput = () => choose({ [key]: input.value });
    return input;
  });
  const show = () => inputs.forEach((input, i) => { input.value = colors[KEYS[i]!]; });
  const back = el("button", "Back to ours", { type: "button" });
  back.onclick = () => {
    choose(OURS);
    show();
  };
  list.append(...inputs.map((input, i) => {
    const label = el("label", NAMES[KEYS[i]!]);
    label.prepend(input);
    return label;
  }), back);
  button.popoverTargetElement = list;
  list.addEventListener("beforetoggle", () => {
    show();
    const { right, bottom } = button.getBoundingClientRect();
    list.style.right = `${Math.max(4, document.documentElement.clientWidth - right)}px`;
    list.style.top = `${bottom + 4}px`;
  });
  box.append(button, list);
}
