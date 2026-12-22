// The Alerts panel: every alert with where it stands, and a form for the stock on the chart behind a button.
import { evaluate, levels, rests, type StockAlert } from "../shared/alerts.ts";
import { currentBase, findBases } from "../shared/bases.ts";
import type { Bar } from "../shared/types.ts";
import { makeAlertStore, type AlertStore } from "./alert-store.ts";
import { el, price } from "./format.ts";
import { section, wideButton } from "./panel-parts.ts";
import type { Panel } from "./panels.ts";
import { pastDay } from "./past.ts";

const MOST = 100;
const REFRESH = 300_000;

function save(store: AlertStore, next: StockAlert[]) {
  if (!store.save(next)) alert("Could not save alerts in this browser.");
}

/** Why this alert can't be added; empty if it can. */
export function refusal(alerts: readonly StockAlert[], next: StockAlert): string {
  if (alerts.length >= MOST) return `Remove an alert before adding more than ${MOST}.`;
  if (next.target !== null && !(next.target > 0)) return "Enter a positive price.";
  const same = (a: StockAlert) => a.symbol === next.symbol && a.kind === next.kind && a.above === next.above && a.target === next.target;
  return alerts.some(same) ? "This alert already exists." : "";
}

function makeForm(store: AlertStore, symbol: string) {
  let pivot: number | undefined;
  const kind = el("select", "", { "aria-label": "Alert level" });
  for (const id of Object.keys(levels) as StockAlert["kind"][]) if (!rests({ kind: id })) kind.append(new Option(levels[id], id));
  const buy = kind.querySelector<HTMLOptionElement>('[value="pivot"]');
  const direction = el("select", "", { "aria-label": "Alert direction" });
  direction.append(new Option("At or above", "above"), new Option("At or below", "below"));
  const amount = el("input", "", { type: "number", step: "any", min: "0", placeholder: "Price ($)", "aria-label": "Price ($)" });
  kind.onchange = () => { amount.disabled = amount.hidden = kind.value !== "price"; };
  const form = el("form", "", { id: "alert-form" });
  form.append(direction, kind, amount, el("button", "Add", { type: "submit" }));
  form.onsubmit = (event) => {
    event.preventDefault();
    const type = kind.value as StockAlert["kind"];
    const target = type === "price" ? amount.valueAsNumber : type === "pivot" ? pivot ?? NaN : null;
    const next = { symbol, kind: type, above: direction.value === "above", target };
    const why = refusal(store.all(), next);
    if (why) return alert(why);
    save(store, [...store.all(), next]);
  };
  return {
    form,
    setBars(bars: Bar[]) {
      if (!buy) return;
      pivot = currentBase(findBases(bars), bars)?.pivot;
      buy.text = pivot ? `Buy point · ${price(pivot)}` : "Buy point unavailable";
      buy.disabled = !pivot;
    },
  };
}

function standing(store: AlertStore, met: boolean | null): string {
  if (met !== null) return met ? "Met" : "Waiting";
  return store.state() === "checking" ? "Checking…" : "Unavailable";
}

function line(store: AlertStore, item: StockAlert, select: (symbol: string) => void): HTMLElement {
  const last = store.latest(item.symbol);
  const { target, met } = evaluate(item, last);
  const go = el("button", item.symbol, { type: "button", class: "name" });
  go.onclick = () => select(item.symbol);
  const remove = el("button", "×", { type: "button", "aria-label": `Remove ${item.symbol} alert`, title: "Remove" });
  remove.onclick = () => save(store, store.all().filter((a) => a !== item));
  const level = [item.above ? "At or above" : "At or below", item.kind === "price" ? "" : levels[item.kind].toLowerCase(), target === null ? "" : price(target)];
  const row = el("li", "", last ? { title: `${price(last.price)} on ${last.date}` } : {});
  row.append(go, el("span", level.filter(Boolean).join(" ")), el("b", standing(store, met), { class: met ? "up" : "" }), remove);
  return row;
}

/** Those met first, each kind under a heading of its own. */
function listed(store: AlertStore, select: (symbol: string) => void): HTMLElement[] {
  const all = store.all(), isMet = (item: StockAlert) => evaluate(item, store.latest(item.symbol)).met === true;
  const under = (title: string, items: StockAlert[]) => {
    if (!items.length) return [];
    const list = el("ul", "", { class: "alerts" });
    list.append(...items.map((item) => line(store, item, select)));
    return section(title, list);
  };
  return [
    ...(store.state() === "failed" ? [el("p", "The last check failed. These are the values from before.")] : []),
    ...(all.length ? [] : [el("p", "No alerts yet.")]),
    ...under("Met", all.filter(isMet)), ...under("Waiting", all.filter((item) => !isMet(item))),
  ];
}

export function makeAlerts(select: (symbol: string) => void) {
  let setBars: (symbol: string, bars: Bar[]) => void = () => {};
  let redraw = () => {};
  const store = makeAlertStore(() => {
    const count = store.all().filter((a) => evaluate(a, store.latest(a.symbol)).met).length;
    const button = document.querySelector<HTMLElement>('[data-panel="alerts"]');
    if (count) button?.setAttribute("data-count", String(count));
    else button?.removeAttribute("data-count");
    if (button) button.title = count ? `Alerts: ${count} met` : "";
    redraw();
  });

  const panel: Panel = {
    id: "alerts",
    title: "Alerts",
    symbolOnly: true,
    render(root, stock) {
      if (!store.readable) {
        root.append(el("p", "Cannot read saved alerts in this browser."));
        return;
      }
      const { form, setBars: show } = makeForm(store, stock.symbol);
      // Alerts are about today: a past day's buy point isn't one to wait for.
      show(pastDay() ? [] : stock.history?.bars ?? []);
      setBars = (symbol, bars) => {
        if (symbol === stock.symbol && root.isConnected) show(bars);
      };
      const list = el("div");
      form.hidden = true;
      const set = wideButton("Set alert", () => {
        form.hidden = !form.hidden;
        if (!form.hidden) form.querySelector<HTMLElement>("select")?.focus();
      });
      root.append(list, set, form);
      redraw = () => {
        if (!list.isConnected) return;
        list.replaceChildren(...listed(store, select));
      };
      redraw();
    },
  };
  window.setInterval(() => void store.refresh(), REFRESH);
  void store.refresh();
  return {
    panel,
    observe(symbol: string, bars: Bar[], fetchedAt: string) {
      setBars(symbol, bars);
      store.observe(symbol, bars, fetchedAt);
    },
  };
}
