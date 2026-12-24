// What a right-click on the chart offers about alerts.
import { levels } from "../shared/alerts.ts";
import { isGroup } from "../shared/industry.ts";
import type { AlertStore } from "./alert-store.ts";
import type { Clicked } from "./alert-lines.ts";
import { say, type SetAlert } from "./alert-menu.ts";
import { without, type Average } from "./alert-set.ts";
import { choice, closeMenu, openMenu, type Spot } from "./context-menu.ts";
import { el, price } from "./format.ts";

export const averageText = (kind: Average) => `the ${levels[kind].toLowerCase()}`;

/** "Alert at" and the price, which can be typed over: a click on the words sets it, and so does Enter. */
export function priceLine(value: number | null, set: (value: number) => void) {
  const form = el("form", "", { class: "at-price" });
  const field = el("input", "", { type: "text", inputmode: "decimal", "aria-label": "Price ($)", placeholder: "price", ...(value !== null && { value: price(value).replaceAll(",", "") }) });
  form.append(el("button", "Alert at", { type: "submit" }), field);
  // Typing selects the whole price, as it's another one that's wanted.
  field.onfocus = () => field.select();
  form.onsubmit = (event) => {
    event.preventDefault();
    closeMenu();
    set(Number(field.value.replaceAll(",", "")));
  };
  return form;
}

function onLine(at: Spot, { alert, level }: NonNullable<Clicked["line"]>, store: AlertStore, set: SetAlert) {
  const name = alert.kind === "price" ? price(level) : averageText(alert.kind as Average);
  openMenu(at, `Alert at ${name}`, [
    ...(alert.met ? [choice(`Set again at ${name}`, () => set(at, alert, alert))] : []),
    choice(`Remove alert at ${name}`, () => { if (!store.save(without(store.all(), alert))) say(at, "Could not save alerts in this browser."); }),
  ]);
}

export function offerAlerts(at: Spot, { symbol, price: value, average, line }: Clicked, store: AlertStore, set: SetAlert) {
  if (isGroup(symbol)) return say(at, "Alerts are for stocks and indexes. A group's line is worked out once a day.");
  if (line) return onLine(at, line, store, set);
  const latest = store.latest(symbol), mean = average && latest?.[average];
  openMenu(at, `Alerts for ${symbol}`, [
    ...(average && mean ? [choice(`Alert at ${averageText(average)}, ${price(mean)}`, () => set(at, { symbol, kind: average, target: null }))] : []),
    priceLine(value, (target) => set(at, { symbol, kind: "price", target })),
  ]);
}
