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

/** A click on it brings the page to the front, with the stock. */
export async function notify(alert: StockAlert, select: (symbol: string) => void) {
  const text = reachedText(alert);
  if (!text || permission() !== "granted") return;
  // The same tag, so that it's there once however many pages show it.
  const how = { body: text.body, icon: "/icon-512.png", tag: tagOf(alert, alert.met!.level) };
  // Where this device gets messages, the server's takes the place of this one, or the other way round (push.ts).
  const worker = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (worker?.active) return worker.showNotification(text.title, { ...how, data: alert.symbol });
  const shown = new Notification(text.title, how);
  shown.onclick = () => {
    window.focus();
    select(alert.symbol);
    shown.close();
  };
}
