// The button over the chart that opens the list of indicators, where they are added, changed and removed.
import { readIndicators, type Indicator } from "../shared/indicators.ts";
import { loadLater } from "./build.ts";
import { el } from "./format.ts";
import { iconButton, setIcon } from "./icons.ts";
import { own } from "./keep.ts";
import { opensUnder, putUnder } from "./menu.ts";

/** Those least like the chart's own lines first. An indicator keeps its colour while it's there. */
export const COLORS = ["#662200", "#8800cc", "#4da6ff", "#001166", "#d6408f", "#a07800"];
/** What the chart can also write or draw, each off until it's switched on. */
export const EXTRAS = { splits: "Splits and the first trading day", selling: "Heavy selling, on an index", volume: "Average volume, 50 bars" };
type Extra = keyof typeof EXTRAS;
const KEPT_EXTRAS = "chart-extras";
const EXTRA_NAMES = Object.keys(EXTRAS) as Extra[];
export const swatch = ({ color }: Indicator) => el("i", "", { class: "swatch", style: `background:${COLORS[color]}` });

function makeExtras(changed: () => void) {
  const read = (value: string | null) => EXTRA_NAMES.filter((name) => (value ?? "").split(" ").includes(name));
  let on = new Set(read(own.getItem(KEPT_EXTRAS)));
  const switches = el("div", "", { class: "extras" });
  const inputs = EXTRA_NAMES.map((name) => {
    const input = el("input", "", { type: "checkbox" });
    input.checked = on.has(name);
    input.onchange = () => {
      if (input.checked) on.add(name);
      else on.delete(name);
      own.setItem(KEPT_EXTRAS, [...on].join(" "));
      changed();
    };
    return input;
  });
  switches.append(...inputs.map((input, i) => {
    const label = el("label", EXTRAS[EXTRA_NAMES[i]!]);
    label.prepend(input);
    return label;
  }));
  own.on(KEPT_EXTRAS, (value) => {
    on = new Set(read(value));
    inputs.forEach((input, i) => { input.checked = on.has(EXTRA_NAMES[i]!); });
    changed();
  });
  return { switches, has: (extra: Extra) => on.has(extra) };
}

/** The button, and the list it opens; `changed` is called after every change. The choice stays for the next visit. */
export function makeIndicatorPicker(box: HTMLElement, changed: () => void) {
  let chosen = readIndicators(own.getItem("indicators"));
  const extras = makeExtras(changed);
  const button = iconButton("indicators", "");
  const list = el("div", "", { class: "indicators", role: "dialog", "aria-label": "Indicators" });
  const rows = el("div"), adds = el("div", "", { class: "adds" });
  list.append(rows, adds, extras.switches);
  box.append(button, list);
  opensUnder(button, list);

  function choose(next: Indicator[]) {
    chosen = next;
    own.setItem("indicators", JSON.stringify(chosen));
    changed();
  }

  function draw() {
    setIcon(button, "indicators", chosen.length ? `Indicators (${chosen.length})` : "Indicators: averages, bands, RSI, MACD and true range");
    button.classList.toggle("on", chosen.length > 0);
    if (list.matches(":popover-open")) void fill();
  }
  // What the list holds is only made when it's opened.
  const fill = () => loadLater().then(({ fillIndicators }) => {
    fillIndicators({ rows, adds }, { now: () => chosen, choose, again: draw });
    putUnder(button, list);
  }, () => {});
  list.addEventListener("toggle", (event) => { if ((event as ToggleEvent).newState === "open") void fill(); });
  draw();
  own.on("indicators", (value) => {
    choose(readIndicators(value));
    draw();
  });
  return {
    now: () => chosen,
    has: extras.has,
    /** All of them at once, in place of those there are. */
    choose(next: Indicator[]) {
      choose(next);
      draw();
    },
  };
}
