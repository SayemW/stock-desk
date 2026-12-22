import { PATTERNS } from "./bases.ts";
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
}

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
