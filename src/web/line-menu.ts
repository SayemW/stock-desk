// What the menu of the chart's lines holds: those on the chart, a search over all there are, and a screen of settings for each.
import { added, canAdd, fitting, KIND_NAMES, KINDS, kindOf, MOST, MOST_PANES, titleOf, usual, type KindName, type Input } from "../shared/indicators.ts";
import { AVERAGES, isAverage, READY, type Indicator } from "../shared/lines.ts";
import type { Own } from "./chart-colours.ts";
import { el } from "./format.ts";
import { colourOf, swatch } from "./line-colours.ts";

/** What the chart can also write or draw, each off until it's switched on. */
const EXTRAS = { splits: "Splits and the first trading day", selling: "Heavy selling, on an index", volume: "Average volume, 50 bars" };
const WIDTHS = ["Thin", "Medium", "Thick"];

interface Menu {
  colors: Pick<Own, "short" | "long">;
  now(): Indicator[];
  choose(next: Indicator[]): void;
  has(extra: string): boolean;
  switchExtra(extra: string): void;
}

const button = (text: string, act: () => void, title = "") => {
  const made = el("button", text, { type: "button", ...(title && { title, "aria-label": title }) });
  made.onclick = act;
  return made;
};
function select(choices: readonly string[], at: number, chosen: (at: number) => void) {
  const made = el("select");
  made.append(...choices.map((name, i) => el("option", name, { value: String(i) })));
  made.value = String(at);
  made.onchange = () => chosen(Number(made.value));
  return made;
}
/** A number is taken as soon as it's one that fits, and put within its limits when the field is left. */
function numberField(kind: KindName, place: number, { min, max, step, start }: Input, value: number, chosen: (value: number) => void) {
  const made = el("input", "", { type: "number", min: String(min), max: String(max), step: String(step), value: String(value) });
  let last = value;
  const take = (next: number) => { if (next !== last) chosen(last = next); };
  made.oninput = () => { if (fitting(kind, place, made.valueAsNumber) === made.valueAsNumber) take(made.valueAsNumber); };
  made.onchange = () => {
    take(fitting(kind, place, made.valueAsNumber) ?? start);
    made.value = String(last);
  };
  return made;
}
function setting(name: string, field: HTMLElement) {
  const label = el("label", "", { class: "setting" });
  // Or a list's choices would be part of its name.
  field.setAttribute("aria-label", name);
  label.append(el("span", name), field);
  return label;
}

/** Returns what shows the menu, or the settings of the line at a place. */
export function makeLineMenu(list: HTMLElement, { colors, now, choose, has, switchExtra }: Menu) {
  const find = (at: number) => now().find((i) => i.color === at);
  const change = (at: number, how: (one: Indicator) => Indicator) => choose(now().map((i) => (i.color === at ? how(i) : i)));

  function row(indicator: Indicator) {
    const name = titleOf(indicator), at = indicator.color, line = el("div", "", { class: "row" });
    const gear = button("⚙", () => settings(at), `Settings: ${name}`), remove = button("×", () => {
      choose(now().filter((i) => i.color !== at));
      menu();
    }, `Remove ${name}`);
    gear.dataset["at"] = String(at);
    line.append(swatch(colourOf(indicator, colors)), el("span", name), gear, remove);
    return line;
  }

  /** All that can be put on whose name has the words looked for. */
  function offers(query: string) {
    const words = query.toLowerCase().split(/\s+/), fits = (name: string) => words.every((word) => name.toLowerCase().includes(word));
    const put = (next: Indicator[]) => () => {
      choose(next);
      settings(next.at(-1)!.color);
    };
    const missing = READY.filter((ready) => !find(ready.color) && fits(titleOf(ready))).map((ready) => button(titleOf(ready), put([...now(), ready])));
    const kinds = KIND_NAMES.filter((kind) => fits(`${KINDS[kind].name} ${KINDS[kind].short}`)).map((kind) => {
      const { name, short } = KINDS[kind], add = button(name, put(added(now(), kind)));
      if (short !== name) add.append(" ", el("small", short));
      add.disabled = !canAdd(now(), kind);
      return add;
    });
    return missing.length + kinds.length ? [...missing, ...kinds] : [el("p", "None by that name.")];
  }

  function menu() {
    const rows = now().map(row), search = el("input", "", { type: "search", placeholder: "Search indicators", "aria-label": "Search indicators" }), adds = el("div", "", { class: "adds" });
    const look = () => adds.replaceChildren(...offers(search.value.trim()));
    search.oninput = look;
    look();
    const extras = el("div", "", { class: "extras" });
    extras.append(...Object.entries(EXTRAS).map(([extra, name]) => {
      const input = el("input", "", { type: "checkbox" }), label = el("label", name);
      input.checked = has(extra);
      input.onchange = () => switchExtra(extra);
      label.prepend(input);
      return label;
    }));
    const full = now().length === MOST ? `There can be ${MOST} lines at most.` : canAdd(now(), "rsi") ? "" : `There can be ${MOST_PANES} strips under the prices at most.`;
    list.replaceChildren(el("b", "On the chart"), ...(rows.length ? rows : [el("p", "Only the prices.")]), search, adds, ...(full ? [el("p", full)] : []), extras);
  }

  function settings(at: number) {
    const one = find(at);
    if (!one) return menu();
    const { kind } = one, note = kindOf(kind)?.note, back = () => {
      menu();
      list.querySelector<HTMLElement>(`[data-at="${at}"]`)?.focus();
    };
    const title = el("b", titleOf(one)), head = el("div", "", { class: "row" });
    const set = (how: (one: Indicator) => Indicator) => {
      change(at, how);
      title.textContent = titleOf(find(at)!);
    };
    const fields = (kindOf(kind)?.inputs ?? []).map((input, place) => {
      const take = (value: number) => set((i) => ({ ...i, values: i.values.with(place, value) })), value = one.values[place]!;
      return setting(input.name, input.choices ? select(input.choices, value, take) : numberField(kind, place, input, value, take));
    });
    if (isAverage(one)) fields.unshift(setting("Type", select(AVERAGES.map((k) => KINDS[k].name), AVERAGES.indexOf(kind), (to) => set((i) => ({ ...i, kind: AVERAGES[to]! })))));
    const colour = el("input", "", { type: "color", value: colourOf(one, colors) });
    colour.oninput = () => set((i) => ({ ...i, paint: colour.value }));
    const width = select(WIDTHS, (one.width ?? 1) - 1, (to) => set(({ width: _, ...i }) => (to ? { ...i, width: (to + 1) as 2 | 3 } : i)));
    const foot = el("div", "", { class: "row foot" });
    foot.append(button("Remove", () => {
      choose(now().filter((i) => i.color !== at));
      menu();
    }), button("Usual settings", () => {
      change(at, usual);
      settings(at);
    }), button("Done", back));
    head.append(button("←", back, "Back to all lines"), title);
    list.replaceChildren(head, ...fields, setting("Colour", colour), setting("Line", width), ...(note ? [el("p", note)] : []), foot);
    list.querySelector<HTMLElement>(".setting > :is(input, select)")!.focus();
  }

  return (at?: number) => (at === undefined ? menu() : settings(at));
}
