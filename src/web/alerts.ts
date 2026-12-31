// The Alerts panel: every alert with where it stands, and a form for the stock on the chart behind a button.
import { evaluate, levels, rests, type StockAlert } from "../shared/alerts.ts";
import { isGroup } from "../shared/industry.ts";
import type { Bar } from "../shared/types.ts";
import { makeAlertMenu } from "./alert-menu.ts";
import { put, unheard, without } from "./alert-set.ts";
import { untilCheck } from "./alert-checker.ts";
import { makeAlertStore, type AlertStore } from "./alert-store.ts";
import { easternTime } from "../shared/eastern.ts";
import { newYork } from "../shared/calendar.ts";
import { dayText, el, price } from "./format.ts";
import { askPermission, notify, permission } from "./notify.ts";
import { section, wideButton } from "./panel-parts.ts";
import type { Panel } from "./panels.ts";
import { own } from "./keep.ts";
import { pastDay } from "./past.ts";
import { loadLater } from "./build.ts";

const REFRESH = 300_000;
/** One check that fails is made good by the next. After this long the panel says so. */
const WORRY = 3 * 60_000;

function save(store: AlertStore, next: StockAlert[]) {
  if (!store.save(next)) alert("Could not save alerts in this browser.");
}

/** `added` is called once a new one is there and the browser has been asked for its permission. */
function makeForm(store: AlertStore, symbol: string, added: () => void) {
  let pivot: number | undefined;
  const kind = el("select", "", { "aria-label": "Alert level" });
  for (const id of Object.keys(levels) as StockAlert["kind"][]) if (!rests({ kind: id })) kind.append(new Option(levels[id], id));
  const buy = kind.querySelector<HTMLOptionElement>('[value="pivot"]');
  const amount = el("input", "", { type: "number", step: "any", min: "0", placeholder: "Price ($)", "aria-label": "Price ($)" });
  kind.onchange = () => { amount.disabled = amount.hidden = kind.value !== "price"; };
  const form = el("form", "", { id: "alert-form" });
  form.append(kind, amount, el("button", "Add", { type: "submit" }));
  form.onsubmit = (event) => {
    event.preventDefault();
    const type = kind.value as StockAlert["kind"];
    const target = type === "price" ? amount.valueAsNumber : type === "pivot" ? pivot ?? NaN : null;
    const why = put(store, { symbol, kind: type, target });
    if (why) return alert(why);
    form.hidden = true;
    // Asked for here, with the first alert, and not before there is one.
    void askPermission().then(added);
  };
  return {
    form,
    setBars(bars: Bar[]) {
      if (!buy) return;
      void loadLater().then(({ currentBase, findBases }) => {
        pivot = currentBase(findBases(bars), bars)?.pivot;
        buy.text = pivot ? `Buy point · ${price(pivot)}` : "Buy point unavailable";
        buy.disabled = !pivot;
      });
    },
  };
}

const levelText = (item: StockAlert, target: number | null) =>
  [item.above ? "Rises to" : "Falls to", item.kind === "price" ? "" : `its ${levels[item.kind].toLowerCase()},`, target === null ? "" : price(target)].filter(Boolean).join(" ");

/** The same alert once more, from now on. */
function again(store: AlertStore, item: StockAlert) {
  const why = put(store, item, item);
  if (why) alert(why);
}

function line(store: AlertStore, item: StockAlert, select: (symbol: string) => void): HTMLElement {
  const last = store.latest(item.symbol), { met } = item;
  const button = (text: string, label: string, act: () => void, className = "") => {
    const made = el("button", text, { type: "button", title: label, "aria-label": `${label}: ${item.symbol}`, class: className });
    made.onclick = act;
    return made;
  };
  const { target } = evaluate(item, last), about = el("span", levelText(item, met ? met.level : target));
  if (!met && isGroup(item.symbol)) about.append(el("br"), "Not checked: alerts are for stocks and indexes");
  else if (!met && store.isUnlisted(item.symbol)) about.append(el("br"), "Not in the list of stocks: if its symbol has changed, this alert can't come");
  else if (!met && last && target === null) about.append(el("br"), "Not known yet: the stock hasn't traded for long enough");
  if (met) about.append(el("br"), `${dayText(newYork(met.at).day)}, ${easternTime(met.at)}`);
  const row = el("li", "", last && !met ? { title: `${price(last.price)} on ${last.date}` } : {});
  row.append(
    button(item.symbol, "Open", () => select(item.symbol), "name"), about,
    el("b", met ? price(met.price) : "", { class: "up" }),
    ...(met ? [button("↻", "Set again", () => again(store, item))] : []),
    button("×", "Remove", () => save(store, without(store.all(), item))),
  );
  return row;
}

/** What keeps alerts from reaching the person, in plain words. */
export function trouble(unchecked: number | null, allowed: ReturnType<typeof permission>, now: number): string[] {
  return [
    ...(unchecked !== null && now - unchecked >= WORRY ? [`Not all alerts could be checked since ${easternTime(unchecked)}. It goes on trying.`] : []),
    // Where they can still be allowed, there's a button for it.
    ...(allowed === "denied" || allowed === "missing" ? [unheard(allowed)] : []),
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

function keepChecking(check: () => unknown) {
  void check();
  window.setTimeout(() => keepChecking(check), untilCheck(Date.now()));
}

/** On the panel's button: how many have been met. */
function showCount(count: number) {
  const button = document.querySelector<HTMLElement>('[data-panel="alerts"]');
  if (!button) return;
  if (count) button.setAttribute("data-count", String(count));
  else button.removeAttribute("data-count");
  button.title = count ? `Alerts: ${count} met` : "";
}

/** The button that shows the form, and hides it again. */
function opener(form: HTMLElement, symbol: string) {
  form.hidden = true;
  return wideButton("Set alert", () => {
    if (isGroup(symbol)) return alert("Alerts are for stocks and indexes. A group's line is worked out once a day.");
    form.hidden = !form.hidden;
    if (!form.hidden) form.querySelector<HTMLElement>("select")?.focus();
  });
}

export function makeAlerts(select: (symbol: string) => void) {
  let setBars: (symbol: string, bars: Bar[]) => void = () => {};
  let redraw = () => {}, changed = () => {};
  const store = makeAlertStore(() => {
    showCount(store.all().filter((a) => a.met).length);
    redraw();
    changed();
  });
  const chart = makeAlertMenu(store);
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
      const list = el("div"), messages = el("div");
      void loadLater().then((all) => all.showMessages(messages, select)).catch(() => {});
      root.append(list, opener(form, stock.symbol), form, el("p", `Or right-click the chart at the price. Checked about once a minute in regular trading hours, 9:30 AM to 4:00 PM ET${own.person === null ? ", while Stock Desk is open" : ""}.`), messages);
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
    for (const met of await store.check()) void notify(met, select).catch(() => {});
  });
  keepChecking(check);
  return {
    panel,
    /** For the chart. */
    chart,
    /** For the menu on rows of the table. */
    store,
    /** `act` is called whenever an alert changes, or a price that one waits for. */
    watch(act: () => void) { changed = act; },
    /** Another price of the stock on the chart, for the next alert to go by. Nothing is drawn for it. */
    moved: store.moved,
    observe(symbol: string, bars: Bar[], fetchedAt: string) {
      setBars(symbol, bars);
      store.observe(symbol, bars, fetchedAt);
    },
  };
}
