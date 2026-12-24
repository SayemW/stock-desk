// Setting an alert, wherever it's done: on the chart, on rows of the table or in the panel.
import { evaluate, levels, type Quote, type StockAlert } from "../shared/alerts.ts";
import type { AlertStore } from "./alert-store.ts";
import { price } from "./format.ts";
import { askPermission, permission } from "./notify.ts";

const MOST = 100;
const FULL = `Remove an alert before adding more than ${MOST}.`, THERE = "This alert already exists.";
export type Average = "sma50" | "sma200";

/** A price as it's written: to the cent, under a dollar to four places. */
export const toCent = (value: number) => Number(value.toFixed(value < 1 ? 4 : 2));

/** All but this one. Every check and every other tab brings new copies, so it's found by what it is. */
export const without = (alerts: readonly StockAlert[], { symbol, kind, above, target, since }: StockAlert) =>
  alerts.filter((a) => !(a.symbol === symbol && a.kind === kind && a.above === above && a.target === target && a.since === since));

/** Why this alert can't be added; empty if it can. */
export function refusal(alerts: readonly StockAlert[], next: StockAlert, latest: Quote | null = null): string {
  if (alerts.length >= MOST) return FULL;
  if (next.target !== null && !(next.target > 0)) return "Enter a positive price.";
  const same = (a: StockAlert) => a.symbol === next.symbol && a.kind === next.kind && a.above === next.above && a.target === next.target && !a.met;
  if (alerts.some(same)) return THERE;
  if (latest && next.kind !== "price" && evaluate(next, latest).target === null) return `${next.symbol} has no ${levels[next.kind].toLowerCase()} to wait for. It takes a stock, and one that has traded for long enough.`;
  return evaluate(next, latest).met ? `${next.symbol} is there already, at ${price(latest!.price)}. Choose another level.` : "";
}

/** Nobody has to say from which side: under the level it waits for the price to rise to it, over it for the fall. */
export function towards(symbol: string, kind: StockAlert["kind"], target: number | null, latest: NonNullable<Quote>, now = Date.now()): StockAlert {
  const next: StockAlert = { symbol, kind, target, above: true, since: now }, level = evaluate(next, latest).target;
  return { ...next, above: level === null || level > latest.price };
}

/** Why a met alert is seen on the page only, in plain words; empty where the browser tells it too. */
export function unheard(allowed: ReturnType<typeof permission> = permission()): string {
  if (allowed === "denied") return "Notifications are switched off for this page in the browser's settings, so a met alert shows only here.";
  if (allowed === "missing") return "This browser can't show notifications here, so a met alert shows only here.";
  return allowed === "default" ? "Notifications aren't allowed yet, so a met alert shows only here." : "";
}

const UNSAVED = "Could not save alerts in this browser.";
const unknown = (symbol: string) => `No price of ${symbol} is known yet. Try again in a moment.`;

/** Puts an alert in place, in place of `old` where it's that one moved or set again. What it gives is why it can't; empty if it's there. */
export function put(store: AlertStore, wanted: Pick<StockAlert, "symbol" | "kind" | "target">, old?: StockAlert, latest = store.latest(wanted.symbol)): string {
  if (!latest) return unknown(wanted.symbol);
  const next = towards(wanted.symbol, wanted.kind, wanted.target, latest), others = old ? without(store.all(), old) : store.all();
  const why = refusal(others, next, latest);
  return why || (store.save([...others, next]) ? "" : UNSAVED);
}

/** Leaves out, with the reason, those that have this alert and those there's no room for: nobody needs to know their prices. */
function worthAsking(alerts: readonly StockAlert[], symbols: readonly string[], { kind, target }: Pick<StockAlert, "kind" | "target">) {
  const have = new Set(alerts.filter((a) => a.kind === kind && a.target === target && !a.met).map((a) => a.symbol));
  const others = symbols.filter((symbol) => !have.has(symbol)), room = Math.max(0, MOST - alerts.length);
  const refused = [...Array<string>(symbols.length - others.length).fill(THERE), ...Array<string>(Math.max(0, others.length - room)).fill(FULL)];
  return { asked: others.slice(0, room), refused };
}

/** The same alert on many stocks, stored in one go. Gives those that were set, and why each of the others wasn't. */
export async function putAll(store: AlertStore, symbols: readonly string[], wanted: Pick<StockAlert, "kind" | "target">) {
  const { asked, refused } = worthAsking(store.all(), symbols, wanted), set: StockAlert[] = [];
  const latest = asked.length ? await store.look(asked) : {};
  for (const symbol of asked) {
    const last = latest[symbol];
    if (!last) {
      refused.push(unknown(symbol));
      continue;
    }
    const next = towards(symbol, wanted.kind, wanted.target, last), why = refusal([...store.all(), ...set], next, last);
    if (why) refused.push(why);
    else set.push(next);
  }
  return !set.length || store.save([...store.all(), ...set]) ? { set, refused } : { set: [], refused: [UNSAVED] };
}

/** Each reason once, with for how many it was; five at most, and how many are left. */
export function reasons(refused: readonly string[]): string[] {
  const times = new Map<string, number>();
  for (const why of refused) times.set(why, (times.get(why) ?? 0) + 1);
  const first = [...times].slice(0, 5), rest = refused.length - first.reduce((sum, [, count]) => sum + count, 0);
  return [...first.map(([why, count]) => (count > 1 ? `${count} not set: ${why}` : why)), ...(rest ? [`And ${rest} more.`] : [])];
}

/** Asked for with the first alert, from a click, and not before there is one. Then says what is still in the way. */
export async function hearing(): Promise<string> {
  await askPermission();
  return unheard();
}
