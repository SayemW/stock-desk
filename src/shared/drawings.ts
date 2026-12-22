// Lines drawn on a stock's chart, as kept in the browser.

/** A place on the chart: a trading day and a price. */
export interface Point {
  time: string;
  price: number;
}

export type Drawing = { kind: "line"; from: Point; to: Point } | { kind: "level"; price: number };

const isPrice = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;
const isPoint = (x: unknown): x is Point => {
  const p = x as Partial<Point> | null | undefined;
  return typeof p?.time === "string" && /^\d{4}-\d\d-\d\d$/.test(p.time) && isPrice(p.price);
};

/** The drawings in stored text; anything that isn't one is left out. */
export function parseDrawings(text: string | null): Drawing[] {
  let stored: unknown;
  try {
    stored = JSON.parse(text ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];
  return stored.filter((d) => (d?.kind === "line" ? isPoint(d.from) && isPoint(d.to) : d?.kind === "level" && isPrice(d.price)));
}

/**
 * The bar that holds `day` when bars are dated by their last day, as weeks and months are: the first
 * on or after it. Null when the day is outside them.
 */
export function barFor(times: readonly string[], day: string): string | null {
  if (!times.length || day < times[0]!) return null;
  // Asked for each end of each line at every redraw, over decades of days, so by halves.
  let from = 0, to = times.length;
  while (from < to) {
    const middle = (from + to) >> 1;
    if (times[middle]! < day) from = middle + 1;
    else to = middle;
  }
  return times[from] ?? null;
}
