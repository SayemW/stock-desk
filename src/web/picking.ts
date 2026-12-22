// Selecting many rows of the table: which ones, and the boxes that show it. What is done with them is in row-actions.ts.
import { el } from "./format.ts";

export function picking() {
  const chosen = new Set<string>();
  /** The last one turned on or off by itself: Shift goes from there. */
  let from = "";
  return {
    has: (symbol: string) => chosen.has(symbol),
    get size() { return chosen.size; },
    turn(symbol: string) {
      if (!chosen.delete(symbol)) chosen.add(symbol);
      from = symbol;
    },
    /** All rows between, with both ends. Before any was selected it begins at the `open` stock. */
    upTo(symbol: string, order: readonly string[], open: string) {
      const to = order.indexOf(symbol), start = [from, open, symbol].map((s) => order.indexOf(s)).find((at) => at >= 0)!;
      for (const one of order.slice(Math.min(start, to), Math.max(start, to) + 1)) chosen.add(one);
      from = symbol;
    },
    /** Every row, or none if they all are already. */
    all(order: readonly string[]) {
      const every = order.every((s) => chosen.has(s));
      chosen.clear();
      from = "";
      if (!every) for (const symbol of order) chosen.add(symbol);
    },
    clear() {
      chosen.clear();
      from = "";
    },
    /** Lets go of those that aren't in the table any more. */
    keep(order: readonly string[]) {
      const shown = new Set(order);
      for (const symbol of chosen) if (!shown.has(symbol)) chosen.delete(symbol);
    },
  };
}

function box(label: string, title: string, act: (event: MouseEvent) => void) {
  const check = el("input", "", { type: "checkbox", class: "pick", "aria-label": label, title });
  check.onclick = (event) => {
    event.stopPropagation();
    act(event);
  };
  return check;
}

/** A row's box. Tab goes past them, as there is one in every row. */
export function pickBox(symbol: string, act: (event: MouseEvent) => void) {
  const check = box(`Select ${symbol}`, "Select. With Shift: all from the last one", act);
  check.tabIndex = -1;
  return check;
}

export const pickAll = (act: () => void) => box("Select every row", "Select every row, or none", act);

/** Brings the boxes and rows that are drawn up to date. */
export function markPicked(table: HTMLTableElement, has: (symbol: string) => boolean, count: number, all: number) {
  for (const row of table.tBodies[0]?.rows ?? []) {
    const on = has(row.dataset.symbol ?? ""), check = row.querySelector<HTMLInputElement>(".pick");
    row.classList.toggle("picked", on);
    if (check) check.checked = on;
  }
  const every = table.tHead?.querySelector<HTMLInputElement>(".pick");
  if (!every) return;
  every.checked = count > 0 && count === all;
  every.indeterminate = count > 0 && count < all;
}
