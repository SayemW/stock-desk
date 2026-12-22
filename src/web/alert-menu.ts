// What a right-click on the chart offers about alerts.
import { evaluate, levels, type StockAlert } from "../shared/alerts.ts";
import { isGroup } from "../shared/industry.ts";
import type { AlertStore } from "./alert-store.ts";
import type { ChartAlerts, Clicked } from "./alert-lines.ts";
import { hearing, put, without, type Average } from "./alert-set.ts";
import { choice, closeMenu, openMenu, type Spot } from "./context-menu.ts";
import { el, price } from "./format.ts";
import { pastDay } from "./past.ts";

export const averageText = (kind: Average) => `the ${levels[kind].toLowerCase()}`;
export const say = (at: Spot, ...texts: string[]) => openMenu(at, "Alert", texts.map((text) => el("p", text)));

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

export function makeAlertMenu(store: AlertStore) {
  /** Says so at the spot if it can't be, or if nobody will hear of it. */
  function set(at: Spot, wanted: Pick<StockAlert, "symbol" | "kind" | "target">, old?: StockAlert) {
    const why = put(store, wanted, old);
    if (why) return say(at, why);
    // One moved has been heard of before.
    if (old) return;
    void hearing().then((silent) => { if (silent) say(at, `Alert set for ${wanted.symbol}.`, silent); });
  }

  function onLine(at: Spot, { alert, level }: NonNullable<Clicked["line"]>) {
    const name = alert.kind === "price" ? price(level) : averageText(alert.kind as Average);
    openMenu(at, `Alert at ${name}`, [
      ...(alert.met ? [choice(`Set again at ${name}`, () => set(at, alert, alert))] : []),
      choice(`Remove alert at ${name}`, () => { if (!store.save(without(store.all(), alert))) say(at, "Could not save alerts in this browser."); }),
    ]);
  }

  const chart: ChartAlerts = {
    of(symbol) {
      if (pastDay()) return [];
      return store.all().filter((a) => a.symbol === symbol).flatMap((alert) => {
        const level = alert.met && alert.kind !== "price" ? alert.met.level : evaluate(alert, store.latest(symbol)).target;
        return level === null ? [] : [{ alert, level }];
      });
    },
    offer(at, { symbol, price: value, average, line }) {
      if (pastDay()) return say(at, "Alerts wait for today's prices. Go back to today to set one.");
      if (isGroup(symbol)) return say(at, "Alerts are for stocks and indexes. A group's line is worked out once a day.");
      if (line) return onLine(at, line);
      const latest = store.latest(symbol), mean = average && latest?.[average];
      openMenu(at, `Alerts for ${symbol}`, [
        ...(average && mean ? [choice(`Alert at ${averageText(average)}, ${price(mean)}`, () => set(at, { symbol, kind: average, target: null }))] : []),
        priceLine(value, (target) => set(at, { symbol, kind: "price", target })),
      ]);
    },
    move(alert, target, at) { set(at, { symbol: alert.symbol, kind: "price", target }, alert); },
  };
  return chart;
}
