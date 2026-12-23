// The computer's own notifications, for alerts.
import { clockTime } from "../shared/live.ts";
import { tagOf, type StockAlert } from "../shared/alerts.ts";
import { price } from "./format.ts";

/** "missing" where the browser has none, or won't for a page at this address. */
export const permission = (): NotificationPermission | "missing" => ("Notification" in globalThis ? Notification.permission : "missing");

/** To be called from a click: browsers ask at no other time. Nothing is asked twice. */
export async function askPermission(): Promise<void> {
  if (permission() === "default") await Notification.requestPermission().catch(() => "default");
}

export function reachedText({ symbol, met }: StockAlert) {
  return met ? { title: `${symbol} reached ${price(met.level)}`, body: `${price(met.price)} at ${clockTime(met.at)} in New York` } : null;
}

/** The same tag for the same thing, so that it's there once however many pages show it. */
export interface Notice { title: string; body: string; tag: string; symbol: string }

export async function notify(alert: StockAlert, select: (symbol: string) => void) {
  const text = reachedText(alert);
  if (text && permission() === "granted") await show({ ...text, tag: tagOf(alert, alert.met!), symbol: alert.symbol }, select);
}

/** A click on it brings the page to the front, with the stock. */
export async function show({ title, body, tag, symbol }: Notice, select: (symbol: string) => void) {
  const how = { body, icon: "/icon-512.png", tag };
  // Where this device gets messages, the server's takes the place of this one, or the other way round (push.ts).
  const worker = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (worker?.active) return worker.showNotification(title, { ...how, data: symbol });
  const shown = new Notification(title, how);
  shown.onclick = () => {
    window.focus();
    if (symbol) select(symbol);
    shown.close();
  };
}
