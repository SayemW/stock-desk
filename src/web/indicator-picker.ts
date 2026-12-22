// The button over the chart that opens the list of indicators, where they are added, changed and removed.
import { added, canAdd, fitting, KIND_NAMES, KINDS, readIndicators, type Indicator } from "../shared/indicators.ts";
import { el } from "./format.ts";

/** Those least like the chart's own lines first. An indicator keeps its colour while it's there. */
export const COLORS = ["#662200", "#8800cc", "#4da6ff", "#001166", "#d6408f", "#a07800"];
/** What the chart can also write or draw, each off until it's switched on. */
export const EXTRAS = { splits: "Splits and the first trading day", selling: "Heavy selling, on an index", volume: "Average volume" };
type Extra = keyof typeof EXTRAS;
const KEPT_EXTRAS = "chart-extras";
const EXTRA_NAMES = Object.keys(EXTRAS) as Extra[];
/** As wide as the list is, in the stylesheet. */
const WIDTH = 340;

export const swatch = ({ color }: Indicator) => el("i", "", { class: "swatch", style: `background:${COLORS[color]}` });

/** A box for each of an indicator's numbers; `set` is given the place and the value of one that changed. */
function inputsOf({ kind, values }: Indicator, set: (place: number, value: number) => void): HTMLElement[] {
  return KINDS[kind].inputs.map(({ name, start, min, max, step }, place) => {
    const input = el("input", "", { type: "number", min: String(min), max: String(max), step: String(step), value: String(values[place]) });
    input.onchange = () => {
      const value = fitting(kind, place, input.valueAsNumber) ?? start;
      input.value = String(value);
      set(place, value);
    };
    const label = el("label", name);
    label.append(input);
    return label;
  });
}

function makeExtras(changed: () => void) {
  const kept = (localStorage.getItem(KEPT_EXTRAS) ?? "").split(" ");
  const on = new Set(EXTRA_NAMES.filter((name) => kept.includes(name)));
  const switches = el("div", "", { class: "extras" });
  switches.append(...EXTRA_NAMES.map((name) => {
    const input = el("input", "", { type: "checkbox" });
    input.checked = on.has(name);
    input.onchange = () => {
      if (input.checked) on.add(name);
      else on.delete(name);
      localStorage.setItem(KEPT_EXTRAS, [...on].join(" "));
      changed();
    };
    const label = el("label", EXTRAS[name]);
    label.prepend(input);
    return label;
  }));
  return { switches, has: (extra: Extra) => on.has(extra) };
}

/** The button, and the list it opens; `changed` is called after every change. The choice stays for the next visit. */
export function makeIndicatorPicker(box: HTMLElement, changed: () => void) {
  let chosen = readIndicators(localStorage.getItem("indicators"));
  const extras = makeExtras(changed);
  const button = el("button", "", { type: "button", title: "Averages, bands, RSI, MACD and true range" });
  const list = el("div", "", { class: "indicators", popover: "auto", role: "dialog", "aria-label": "Indicators" });
  const rows = el("div"), adds = el("div", "", { class: "adds" });
  list.append(rows, adds, extras.switches);
  box.append(button, list);
  button.popoverTargetElement = list;
  list.addEventListener("beforetoggle", () => {
    const { left, bottom } = button.getBoundingClientRect();
    list.style.left = `${Math.max(4, Math.min(left, innerWidth - WIDTH - 4))}px`;
    list.style.top = `${bottom + 4}px`;
  });

  function choose(next: Indicator[]) {
    chosen = next;
    localStorage.setItem("indicators", JSON.stringify(chosen));
    changed();
  }

  function row(indicator: Indicator) {
    const { name } = KINDS[indicator.kind];
    const line = el("div", "", { class: "row" });
    const remove = el("button", "×", { type: "button", title: `Remove ${name}`, "aria-label": `Remove ${name}` });
    remove.onclick = () => {
      choose(chosen.filter((i) => i.color !== indicator.color));
      draw();
    };
    // Its other numbers may have changed since the row was made.
    const inputs = inputsOf(indicator, (place, value) => choose(chosen.map((i) =>
      i.color === indicator.color ? { ...i, values: i.values.map((v, at) => (at === place ? value : v)) } : i)));
    line.append(swatch(indicator), el("span", name), ...inputs, remove);
    return line;
  }

  function draw() {
    button.textContent = chosen.length ? `Indicators (${chosen.length})` : "Indicators";
    rows.replaceChildren(...chosen.map(row));
    adds.replaceChildren(...KIND_NAMES.map((kind) => {
      const add = el("button", `+ ${KINDS[kind].name}`, { type: "button" });
      add.disabled = !canAdd(chosen, kind);
      add.onclick = () => {
        choose(added(chosen, kind));
        draw();
      };
      return add;
    }));
  }
  draw();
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
