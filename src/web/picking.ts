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
      this.clear();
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

interface Rows {
  table: HTMLTableElement;
  /** The rows in the order shown; none where they aren't stocks. */
  order(): string[];
  /** The stock whose chart is open. */
  open(): string;
}

/** The selection in a table that draws only the rows in sight. */
export function rowPicks({ table, order, open }: Rows) {
  const chosen = picking();
  const picks = {
    /** Called when other rows are selected or shown. */
    changed: () => {},
    get size() { return chosen.size; },
    /** In the order shown. */
    now: () => order().filter(chosen.has),
    clear: () => change(chosen.clear),
    /** After other rows were drawn. What isn't shown any more can't be meant. */
    drawn() {
      chosen.keep(order());
      picks.changed();
    },
    /** Whether a click on a row was meant for the selection. */
    clicked(event: MouseEvent, symbol: string) {
      if (!order().includes(symbol)) return false;
      if (event.shiftKey) change(() => chosen.upTo(symbol, order(), open()));
      else if (event.ctrlKey || event.metaKey) change(() => chosen.turn(symbol));
      else return false;
      return true;
    },
    /** Tab goes past the rows' boxes, as there is one in every row. */
    row(cell: HTMLElement, symbol: string) {
      const check = box(`Select ${symbol}`, "Select. With Shift: all from the last one", (event) => { if (!picks.clicked(event, symbol)) change(() => chosen.turn(symbol)); });
      check.tabIndex = -1;
      cell.prepend(check);
    },
    heading: (cell: HTMLElement) => cell.prepend(box("Select every row", "Select every row, or none", () => change(() => chosen.all(order())))),
    /** Brings the boxes and rows that are drawn up to date. */
    show() {
      for (const row of table.tBodies[0]?.rows ?? []) {
        const on = chosen.has(row.dataset.symbol ?? ""), check = row.querySelector<HTMLInputElement>(".pick");
        row.classList.toggle("picked", on);
        if (check) check.checked = on;
      }
      const every = table.tHead?.querySelector<HTMLInputElement>(".pick"), all = order().length;
      if (!every) return;
      every.checked = chosen.size > 0 && chosen.size === all;
      every.indeterminate = chosen.size > 0 && chosen.size < all;
    },
  };
  function change(act: () => void) {
    act();
    picks.show();
    picks.changed();
  }
  // Shift would select the text between two clicks.
  table.addEventListener("mousedown", (event) => { if (event.shiftKey) event.preventDefault(); });
  return picks;
}
