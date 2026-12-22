// The Alerts panel: every alert with where it stands, and a form for the stock on the chart behind a button.
import { evaluate, levels, rests, type Quote, type StockAlert } from "../shared/alerts.ts";
import { currentBase, findBases } from "../shared/bases.ts";
import { isGroup } from "../shared/industry.ts";
import type { Bar } from "../shared/types.ts";
import { makeAlertStore, type AlertStore } from "./alert-store.ts";
import { clockTime } from "../shared/live.ts";
import { newYork } from "../shared/calendar.ts";
import { dayText, el, price } from "./format.ts";
import { askPermission, notify, permission } from "./notify.ts";
import { section, wideButton } from "./panel-parts.ts";
import type { Panel } from "./panels.ts";
import { pastDay } from "./past.ts";

const MOST = 100;
const REFRESH = 300_000;
const EVERY = 60_000;
/** One check that fails is made good by the next. After this long the panel says so. */
const WORRY = 3 * 60_000;

function save(store: AlertStore, next: StockAlert[]) {
  if (!store.save(next)) alert("Could not save alerts in this browser.");
}

/** Why this alert can't be added; empty if it can. */
export function refusal(alerts: readonly StockAlert[], next: StockAlert, latest: Quote | null = null): string {
  if (alerts.length >= MOST) return `Remove an alert before adding more than ${MOST}.`;
  if (next.target !== null && !(next.target > 0)) return "Enter a positive price.";
  const same = (a: StockAlert) => a.symbol === next.symbol && a.kind === next.kind && a.above === next.above && a.target === next.target;
  if (alerts.some(same)) return "This alert already exists.";
  if (latest && next.kind !== "price" && evaluate(next, latest).target === null) return `${next.symbol} has no ${levels[next.kind].toLowerCase()} yet: it hasn't traded for long enough.`;
  return evaluate(next, latest).met ? `${next.symbol} is there already, at ${price(latest!.price)}. Choose another level.` : "";
}

/** `added` is called once a new one is there and the browser has been asked for its permission. */
function makeForm(store: AlertStore, symbol: string, added: () => void) {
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
    const next = { symbol, kind: type, above: direction.value === "above", target, since: Date.now() };
    const why = refusal(store.all(), next, store.latest(symbol));
    if (why) return alert(why);
    save(store, [...store.all(), next]);
    form.hidden = true;
    // Asked for here, with the first alert, and not before there is one.
    void askPermission().then(added);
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

const levelText = (item: StockAlert, target: number | null) =>
  [item.above ? "At or above" : "At or below", item.kind === "price" ? "" : levels[item.kind].toLowerCase(), target === null ? "" : price(target)].filter(Boolean).join(" ");

/** The same alert once more, from now on. */
function again(store: AlertStore, item: StockAlert) {
  const next: StockAlert = { ...item, since: Date.now(), met: undefined };
  const others = store.all().filter((a) => a !== item), why = refusal(others, next, store.latest(item.symbol));
  if (why) return alert(why);
  save(store, [...others, next]);
}

function line(store: AlertStore, item: StockAlert, select: (symbol: string) => void): HTMLElement {
  const last = store.latest(item.symbol), { met } = item;
  const button = (text: string, label: string, act: () => void, className = "") => {
    const made = el("button", text, { type: "button", title: label, "aria-label": `${label}: ${item.symbol}`, class: className });
    made.onclick = act;
    return made;
  };
  const { target } = evaluate(item, last), about = el("span", levelText(item, met ? met.level : target));
  if (!met && last && target === null) about.append(el("br"), "Not known yet: the stock hasn't traded for long enough");
  if (met) about.append(el("br"), `${dayText(newYork(met.at).day)}, ${clockTime(met.at)}`);
  const row = el("li", "", last && !met ? { title: `${price(last.price)} on ${last.date}` } : {});
  row.append(
    button(item.symbol, "Open", () => select(item.symbol), "name"), about,
    el("b", met ? price(met.price) : "", { class: "up" }),
    ...(met ? [button("↻", "Set again", () => again(store, item))] : []),
    button("×", "Remove", () => save(store, store.all().filter((a) => a !== item))),
  );
  return row;
}

/** What keeps alerts from reaching the person, in plain words. */
export function trouble(unchecked: number | null, allowed: ReturnType<typeof permission>, now: number): string[] {
  return [
    ...(unchecked !== null && now - unchecked >= WORRY ? [`Not all alerts could be checked since ${clockTime(unchecked)} in New York. It goes on trying.`] : []),
    ...(allowed === "denied" ? ["Notifications are switched off for this page in the browser's settings, so a met alert shows only here."] : []),
    ...(allowed === "missing" ? ["This browser can't show notifications here, so a met alert shows only here."] : []),
  ];
}

/** Those met first, each kind under a heading of its own. */
function listed(store: AlertStore, select: (symbol: string) => void, redraw: () => void): HTMLElement[] {
  const all = store.all(), said = trouble(store.unchecked(), permission(), Date.now()).map((text) => el("p", text));
  const under = (title: string, items: StockAlert[]) => {
    if (!items.length) return [];
    const list = el("ul", "", { class: "alerts" });
    list.append(...items.map((item) => line(store, item, select)));
    return section(title, list);
  };
  const allow = wideButton("Allow notifications", () => void askPermission().then(redraw));
  return [
    ...(all.length ? [...said, ...(permission() === "default" ? [allow] : [])] : [el("p", "No alerts yet.")]),
    ...under("Met", all.filter((a) => a.met).sort((a, b) => b.met!.at - a.met!.at)), ...under("Waiting", all.filter((a) => !a.met)),
  ];
}

/** Only one tab asks, or each would tell the person. Without locks, as on an unsafe address, every tab does. */
const alone = (work: () => Promise<void>) =>
  navigator.locks ? navigator.locks.request("alert-check", { ifAvailable: true }, (lock) => (lock ? work() : undefined)) : work();

export function makeAlerts(select: (symbol: string) => void) {
  let setBars: (symbol: string, bars: Bar[]) => void = () => {};
  let redraw = () => {};
  const store = makeAlertStore(() => {
    const count = store.all().filter((a) => a.met).length;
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
      const { form, setBars: show } = makeForm(store, stock.symbol, () => redraw());
      // Alerts are about today: a past day's buy point isn't one to wait for.
      show(pastDay() ? [] : stock.history?.bars ?? []);
      setBars = (symbol, bars) => {
        if (symbol === stock.symbol && root.isConnected) show(bars);
      };
      const list = el("div");
      form.hidden = true;
      const set = wideButton("Set alert", () => {
        if (isGroup(stock.symbol)) return alert("Alerts are for stocks and indexes. A group's line is worked out once a day.");
        form.hidden = !form.hidden;
        if (!form.hidden) form.querySelector<HTMLElement>("select")?.focus();
      });
      root.append(list, set, form, el("p", "Checked about once a minute in regular trading hours, 9:30 to 16:00 in New York, while Stock Desk is open."));
      redraw = () => {
        if (!list.isConnected) return;
        list.replaceChildren(...listed(store, select, () => redraw()));
      };
      redraw();
    },
  };
  window.setInterval(() => void store.refresh(), REFRESH);
  void store.refresh();
  const check = () => alone(async () => {
    for (const met of await store.check()) notify(met, select);
  });
  window.setInterval(() => void check(), EVERY);
  void check();
  return {
    panel,
    observe(symbol: string, bars: Bar[], fetchedAt: string) {
      setBars(symbol, bars);
      store.observe(symbol, bars, fetchedAt);
    },
  };
}
