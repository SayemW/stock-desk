import { evaluate, levels, quote, type Quote, type StockAlert } from "../shared/alerts.ts";
import { currentBase, findBases } from "../shared/bases.ts";
import type { Bar } from "../shared/types.ts";
import { api } from "./api.ts";
import { el, price } from "./format.ts";
import type { Panel } from "./panels.ts";

const key = "stock-desk:alerts";

export function makeAlerts(select: (symbol: string) => void) {
  let alerts: StockAlert[] = [];
  let readable = true;
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(stored) || !stored.every(a => a && typeof a.symbol === "string" &&
      Object.hasOwn(levels, a.kind) && typeof a.above === "boolean" &&
      (a.target === null || Number.isFinite(a.target)))) throw new Error();
    alerts = stored;
  } catch {
    readable = false;
  }
  let quotes: Record<string, Quote> = {};
  let failed = false;
  let request = 0;
  let updatePivot: (symbol: string, bars: Bar[]) => void = () => {};
  let redraw = () => {};
  const viewed = new Map<string, Quote>();
  function latest(symbol: string) {
    const chart = viewed.get(symbol);
    const bulk = quotes[symbol];
    if (!bulk || !chart) return bulk ?? chart ?? null;
    if (chart.date !== bulk.date) return chart.date > bulk.date ? chart : bulk;
    return chart.fetchedAt > bulk.fetchedAt ? chart : bulk;
  }

  function update() {
    const count = alerts.filter(a => evaluate(a, latest(a.symbol)).met).length;
    const button = document.querySelector('[data-panel="alerts"]');
    if (button) button.textContent = count ? `Alerts (${count})` : "Alerts";
    redraw();
  }

  async function refresh() {
    const id = ++request;
    const params = new URLSearchParams();
    for (const symbol of new Set(alerts.map(a => a.symbol))) params.append("symbol", symbol);
    try {
      const result = alerts.length ? await api<Record<string, Quote>>(`alert-quotes?${params}`) : {};
      if (request !== id) return;
      quotes = result;
      failed = false;
    } catch {
      if (request !== id) return;
      failed = true;
    }
    update();
  }

  function save(next: StockAlert[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      return alert("Could not save alerts in this browser.");
    }
    alerts = next;
    update();
    void refresh();
  }

  const panel: Panel = {
    id: "alerts",
    title: "Alerts",
    symbolOnly: true,
    render(root, stock) {
      if (!readable) {
        root.append(el("p", "Cannot read saved alerts in this browser."));
        return;
      }
      let pivot: number | undefined;
      const kind = el("select", "", { "aria-label": "Alert level" });
      for (const [id, label] of Object.entries(levels)) kind.append(new Option(label, id));
      const buy = kind.querySelector<HTMLOptionElement>('[value="pivot"]')!;
      updatePivot = (symbol, bars) => {
        if (symbol !== stock.symbol || !root.isConnected) return;
        pivot = currentBase(findBases(bars), bars)?.pivot;
        buy.text = pivot ? `Buy point · ${price(pivot)}` : "Buy point unavailable";
        buy.disabled = !pivot;
      };
      updatePivot(stock.symbol, stock.history?.bars ?? []);
      const direction = el("select", "", { "aria-label": "Alert direction" });
      direction.append(new Option("At or above", "above"), new Option("At or below", "below"));
      const amount = el("input", "", { type: "number", step: "any", min: "0", placeholder: "Price ($)", "aria-label": "Price ($)" });
      kind.onchange = () => { amount.disabled = amount.hidden = kind.value !== "price"; };
      const add = el("button", "Add alert", { type: "submit" });
      const form = el("form", "", { id: "alert-form" });
      form.append(direction, kind, amount, add);
      form.onsubmit = event => {
        event.preventDefault();
        if (alerts.length >= 100) return alert("Remove an alert before adding more than 100.");
        const type = kind.value as StockAlert["kind"];
        const target = type === "price" ? amount.valueAsNumber : type === "pivot" ? pivot! : null;
        if (target !== null && !(target > 0)) return alert("Enter a positive price.");
        const above = direction.value === "above";
        if (alerts.some(a => a.symbol === stock.symbol && a.kind === type && a.above === above && a.target === target)) {
          return alert("This alert already exists.");
        }
        save([...alerts, { symbol: stock.symbol, kind: type, above, target }]);
      };
      const list = el("div");
      root.append(form, el("p", "Saved in this browser. Checks cached daily prices every 5 minutes while open. Buy points stay fixed."), list);
      redraw = () => {
        if (!list.isConnected) return;
        list.replaceChildren();
        if (failed) list.append(el("p", "Refresh failed. Showing previous values."));
        if (!alerts.length) list.append(el("p", "No alerts yet."));
        for (const item of alerts) {
          const last = latest(item.symbol);
          const { target, met } = evaluate(item, last);
          const go = el("button", item.symbol);
          go.onclick = () => select(item.symbol);
          const remove = el("button", "Remove", { "aria-label": `Remove ${item.symbol} alert` });
          remove.onclick = () => save(alerts.filter(a => a !== item));
          const head = el("header");
          head.append(go, remove);
          const label = `${item.above ? "≥" : "≤"} ${levels[item.kind]} ${target === null ? "" : price(target)}`;
          list.append(head, el("h3", label), el("div", met === null ? "Unavailable" : met ? "Met" : "Waiting", { class: met ? "up" : "" }));
          if (last) list.append(el("p", `${price(last.price)} · ${last.date}`));
        }
      };
      redraw();
    },
  };
  window.setInterval(refresh, 300_000);
  void refresh();
  return {
    panel,
    observe(symbol: string, bars: Bar[], fetchedAt: string) {
      updatePivot(symbol, bars);
      viewed.set(symbol, quote(bars, Date.parse(fetchedAt) || 0));
      update();
    },
  };
}
