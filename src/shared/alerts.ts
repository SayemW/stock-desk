import { PATTERNS } from "./patterns.ts";
import type { Watched } from "./alert-check.ts";
import { newYork } from "./calendar.ts";
import type { Bar } from "./types.ts";

export const levels = { price: "Price", sma50: "50-day average", sma200: "200-day average", pivot: "Buy point" };

/** An alert on a pattern while those are switched off: kept, but not shown or watched. */
export const rests = (alert: Pick<StockAlert, "kind">) => !PATTERNS && alert.kind === "pivot";

export interface StockAlert {
  symbol: string;
  kind: keyof typeof levels;
  above: boolean;
  /** Fixed when created for price and buy point alerts. */
  target: number | null;
  /** When it was set, in ms: only prices from then on count. Missing in one from before this was kept. */
  since?: number;
  /** Set once it's met. It then stays so until it's set again. */
  met?: { at: number; price: number; level: number };
}

/** The same for the page's own notification and the message from the server, so that an alert shows once on a device. Met again on another day, it's a new one. */
export const tagOf = ({ symbol, kind, above }: Pick<StockAlert, "symbol" | "kind" | "above">, { at, level }: { at: number; level: number }) =>
  `${symbol} ${kind} ${above ? "above" : "below"} ${level.toFixed(2)} ${newYork(at).day}`;

/** POST /api/alert-check {alerts}: which are met, which couldn't be checked, and which wait for an average the stock doesn't have yet, by their place in the list. */
export interface CheckAnswer {
  met: { alert: number; at: number; price: number; level: number }[];
  failed: number[];
  unknown: number[];
}

/** What the check needs of an alert. A buy point is a price once it's set. */
export const watchedOf = ({ symbol, kind, above, target, since = 0 }: StockAlert): Watched =>
  ({ symbol, kind: kind === "pivot" ? "price" : kind, above, target, since });

export function quote(bars: Bar[], fetchedAt = 0) {
  const last = bars.at(-1);
  if (!last) return null;
  const mean = (n: number) => bars.length < n ? null : bars.slice(-n).reduce((sum, b) => sum + b.close, 0) / n;
  return { fetchedAt, date: last.time, price: last.close, sma50: mean(50), sma200: mean(200) };
}

export type Quote = ReturnType<typeof quote>;

export function evaluate(alert: StockAlert, latest: Quote) {
  const { kind, above } = alert;
  const target = kind === "sma50" || kind === "sma200" ? latest?.[kind] ?? null : alert.target;
  const met = !latest || target === null ? null : above ? latest.price >= target : latest.price <= target;
  return { target, met };
}
