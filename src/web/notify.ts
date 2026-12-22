// The computer's own notifications, for alerts.
import { clockTime } from "../shared/live.ts";
import type { StockAlert } from "../shared/alerts.ts";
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
export function notify(alert: StockAlert, select: (symbol: string) => void) {
  const text = reachedText(alert);
  if (!text || permission() !== "granted") return;
  // The same tag, so that it's there once however many pages show it.
  const shown = new Notification(text.title, { body: text.body, icon: "/icon-512.png", tag: `${alert.symbol} ${alert.kind} ${alert.met!.at}` });
  shown.onclick = () => {
    window.focus();
    select(alert.symbol);
    shown.close();
  };
}
