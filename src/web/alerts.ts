// The Alerts panel: a form for the stock on the chart, and every alert with where it stands.
import { evaluate, levels, rests, type StockAlert } from "../shared/alerts.ts";
import { currentBase, findBases } from "../shared/bases.ts";
import type { Bar } from "../shared/types.ts";
import { makeAlertStore, type AlertStore } from "./alert-store.ts";
import { el, price } from "./format.ts";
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
  form.append(direction, kind, amount, el("button", "Add alert", { type: "submit" }));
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

function lines(store: AlertStore, item: StockAlert, select: (symbol: string) => void): HTMLElement[] {
  const last = store.latest(item.symbol);
  const { target, met } = evaluate(item, last);
  const go = el("button", item.symbol);
  go.onclick = () => select(item.symbol);
  const remove = el("button", "Remove", { "aria-label": `Remove ${item.symbol} alert` });
  remove.onclick = () => save(store, store.all().filter((a) => a !== item));
  const head = el("header");
  head.append(go, remove);
  const label = `${item.above ? "≥" : "≤"} ${levels[item.kind]} ${target === null ? "" : price(target)}`;
  return [
    head,
    el("h3", label),
    el("div", standing(store, met), { class: met ? "up" : "" }),
    ...(last ? [el("p", `${price(last.price)} · ${last.date}`)] : []),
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
      root.append(form, list);
      redraw = () => {
        if (!list.isConnected) return;
        list.replaceChildren(
          ...(store.state() === "failed" ? [el("p", "Refresh failed. Showing previous values.")] : []),
          ...(store.all().length ? [] : [el("p", "No alerts yet. They're kept in this browser.")]),
          ...store.all().flatMap((item) => lines(store, item, select)),
        );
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
