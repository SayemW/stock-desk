import { newYork } from "../shared/calendar.ts";
import { atPrice, type LiveQuote, type Stored as StoredValues } from "../shared/live.ts";
import { choices, editColumns, layout, withColumn, type Layout } from "./columns.ts";
import type { TableValues } from "../shared/measure-types.ts";
import type { Row } from "../shared/types.ts";
import { post } from "./api.ts";
import { own } from "./keep.ts";
import { rearranged } from "./parts.ts";
import type { Flags } from "./flags.ts";
import { markPicked, pickAll, pickBox, picking } from "./picking.ts";
import { el } from "./format.ts";
import { pastDay } from "./past.ts";
import { columns, compare, earnedOf, fill, read, tableCsv, type Entry, type Rated, type Scores, type Sort } from "./table-cells.ts";

type Quote = Omit<LiveQuote, "at">;
type TimedQuote = Quote & { at: number; day: string };
type Measured = TableValues["rows"][number];
type Stored = Pick<Measured, "priceDay" | "partial">;

export function superseded(day: string, stored?: Stored) {
  if (!stored) return false;
  return stored.priceDay > day || (stored.priceDay === day && !stored.partial);
}

const HEIGHT = 25;
const BUFFER = 6;

export function rowWindow(top: number, height: number, length: number) {
  const start = Math.min(length, Math.max(0, Math.floor(top / HEIGHT)));
  const end = Math.min(length, Math.ceil((top + Math.max(0, height)) / HEIGHT));
  return { start, end };
}

function spacer(body: HTMLTableSectionElement, count: number) {
  if (!count) return;
  const tr = body.insertRow();
  tr.setAttribute("aria-hidden", "true");
  tr.style.height = count * HEIGHT + "px";
}

/** Always worked out from what is stored, so that putting in a second quote starts afresh. */
export function withQuote(row: Rated, stored?: StoredValues, quote?: Quote & { day: string }): Rated {
  if (!quote) return row;
  return { ...row, values: { ...row.values, ...(stored ? atPrice(stored, quote) : { price: quote.price, change: quote.change }) } };
}

class StockTable {
  entries: Entry[] = [];
  ordered: Rated[] = [];
  selected = "";
  sort: Sort | null = null;
  scores: (symbol: string) => Partial<Scores> = () => ({});
  /** The columns chosen, and those shown: a report can bring one of its own. */
  view = layout(own.getItem("stock-columns"));
  shown = this.view;
  own: string | undefined;
  fields = columns(this.shown.visible);
  extra = new Map<string, TableValues["rows"][number]>();
  quotes = new Map<string, TimedQuote>();
  generation = 0;
  measuring: Promise<void> = Promise.resolve();
  count = document.querySelector<HTMLElement>("#row-count")!;
  /** How many stocks the list has and of when, apart from the flags' filter. */
  counted = "";
  table: HTMLTableElement;
  wrap: HTMLElement;
  pick: (symbol: string) => void;
  flags: Flags;
  picking = picking();
  /** Called when other rows are selected or shown. */
  onShown = () => {};
  visibleKey = "";
  first = -1;
  last = -1;

  constructor(table: HTMLTableElement, pick: (symbol: string) => void, flags: Flags) {
    this.table = table;
    this.flags = flags;
    this.wrap = table.parentElement!;
    this.pick = pick;
    table.style.tableLayout = "fixed";
    this.wrap.style.overflowAnchor = "none";
    this.wrap.addEventListener("scroll", () => this.paint());
    new ResizeObserver(() => this.paint(true)).observe(this.wrap);
    document.querySelector<HTMLButtonElement>("#columns")!.onclick = () => editColumns(this.view, next => this.configure(next));
    flags.attach({
      symbols: () => this.entries.map(e => e.symbol),
      redraw: () => { this.header(); this.draw(); },
      sort: () => this.sortBy({ key: "flag", down: false }),
    });
    own.on("stock-columns", (value) => this.configure(layout(value)));
    this.header();
  }

  configure(next: Layout) {
    this.view = next;
    this.arrange(this.own);
    this.reload();
    rearranged();
  }

  /** Sets the columns up again, with the report's `own` if it has one. */
  arrange(own?: string) {
    this.own = own;
    this.shown = withColumn(this.view, own);
    this.fields = columns(this.shown.visible);
    if (this.sort && this.sort.key !== "flag" && !this.shown.visible.includes(this.sort.key)) this.sort = null;
    this.header();
  }

  header() {
    const head = el("thead");
    const titles = head.insertRow();
    for (const c of this.fields) {
      const mark = this.sort?.key === c.key ? (this.sort.down ? " ↓" : " ↑") : "";
      const th = el("th", c.title + mark, c.text ? { class: "text" } : {});
      th.title = choices.get(c.key)?.name ?? c.title;
      th.style.width = (c.text && c.key !== "symbol" ? 210 : Math.max(c.key === "symbol" ? 100 : 82, 28 + c.title.length * 7)) + "px";
      th.onclick = () => this.sortBy({ key: c.key, down: this.sort?.key === c.key ? !this.sort.down : !c.text });
      if (c.key === "symbol") {
        this.flags.heading(th);
        th.prepend(pickAll(() => this.change(() => this.picking.all(this.shownSymbols()))));
      }
      titles.append(th);
    }
    this.table.tHead = head;
    this.showPicked();
  }

  shownSymbols = () => this.ordered.map(row => row.symbol);
  /** The rows selected, in the order shown. */
  picked = () => this.shownSymbols().filter(this.picking.has);

  change(act: () => void) {
    act();
    this.showPicked();
    this.onShown();
  }

  /** A click on a row, or on its box. */
  clicked(event: MouseEvent, symbol: string, box: boolean) {
    if (event.shiftKey) this.change(() => this.picking.upTo(symbol, this.shownSymbols(), this.selected));
    else if (box || event.ctrlKey || event.metaKey) this.change(() => this.picking.turn(symbol));
    else this.pick(symbol);
  }

  showPicked() {
    markPicked(this.table, this.picking.has, this.picking.size, this.ordered.length);
  }

  sortBy(sort: Sort) {
    this.sort = sort;
    this.wrap.scrollTop = 0;
    this.header();
    this.draw();
  }

  async refresh() {
    const request = ++this.generation;
    const symbols = this.entries.map(e => e.symbol);
    const ids = this.shown.visible.filter(id => choices.has(id));
    this.count.removeAttribute("title");
    this.counted = symbols.length + (symbols.length === 1 ? " stock" : " stocks");
    this.showCount();
    if (!symbols.length) return;
    try {
      const result = await post<TableValues>("values", { symbols, ids });
      if (this.generation !== request) return;
      this.extra = new Map(result.rows.map(row => [row.symbol, row]));
      for (const [symbol, quote] of this.quotes) {
        if (superseded(quote.day, this.extra.get(symbol))) this.quotes.delete(symbol);
      }
      if (pastDay()) this.counted += " · as of " + result.asOf;
      else if (result.updated && result.rows.length) {
        const updated = new Date(result.updated);
        const stamp = updated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        const today = updated.toDateString() === new Date().toDateString();
        this.counted += " · updated " + (today ? stamp : updated.toLocaleDateString());
        this.count.title = "Measures updated " + updated.toLocaleString();
      }
      this.draw();
    } catch {
      if (this.generation !== request) return;
      this.counted += " · measures unavailable";
      this.showCount();
    }
  }

  showCount() {
    const about = this.flags.about();
    this.count.textContent = about ? `${this.ordered.length} with ${about} of ${this.counted}` : this.counted;
  }

  draw() {
    this.ordered = this.entries.filter(e => this.flags.shows(e.symbol)).map(e => {
      const row = this.extra.get(e.symbol);
      const rated = { ...e, flag: this.flags.of(e.symbol), ...this.scores(e.symbol), ...(row && { name: row.name, values: row.values, loadFailed: false }) };
      return this.priced(rated);
    });
    const sort = this.sort;
    if (sort) this.ordered.sort((a, b) => compare(a, b, sort));
    // What isn't shown any more can't be meant.
    this.picking.keep(this.shownSymbols());
    this.showCount();
    this.table.setAttribute("aria-rowcount", String(this.ordered.length + 1));
    this.paint(true);
    this.onShown();
  }

  priced = (row: Rated) => withQuote(row, this.extra.get(row.symbol), this.quotes.get(row.symbol));

  range() {
    return rowWindow(this.wrap.scrollTop, this.wrap.clientHeight - this.table.tHead!.offsetHeight, this.ordered.length);
  }

  visible = () => {
    const { start, end } = this.range();
    return this.ordered.slice(start, end).map(row => row.symbol);
  };

  paint(force = false) {
    const key = this.visible().join(",");
    if (this.visibleKey !== key) {
      this.visibleKey = key;
      document.dispatchEvent(new Event("visible-rows-changed"));
    }
    const { start, end } = this.range();
    if (!force && start >= this.first && end <= this.last) return;
    this.first = Math.max(0, start - BUFFER);
    this.last = Math.min(this.ordered.length, end + BUFFER);
    const body = el("tbody");
    spacer(body, this.first);
    for (let i = this.first; i < this.last; i++) this.renderRow(body.insertRow(), i);
    spacer(body, this.ordered.length - this.last);
    const old = this.table.tBodies[0];
    if (old) old.replaceWith(body);
    else this.table.append(body);
    this.showPicked();
    this.pin();
  }

  renderRow(tr: HTMLTableRowElement, index: number) {
    const row = this.ordered[index]!;
    const entry = this.priced(row);
    tr.dataset.symbol = entry.symbol;
    tr.style.height = HEIGHT + "px";
    tr.setAttribute("aria-rowindex", String(index + 2));
    tr.setAttribute("aria-selected", String(entry.symbol === this.selected));
    tr.onclick = (event) => this.clicked(event, entry.symbol, false);
    // Shift would select the text between two clicks.
    tr.onmousedown = (event) => { if (event.shiftKey) event.preventDefault(); };
    for (const c of this.fields) {
      const cell = tr.insertCell();
      cell.style.overflow = "hidden";
      cell.style.textOverflow = "ellipsis";
      fill(cell, c, c.key === "name" && entry.loadFailed ? "Couldn't be loaded" : read(entry, c.key), earnedOf(entry, c.key));
      if (c.key === "symbol") {
        this.flags.mark(cell, entry.symbol);
        cell.prepend(pickBox(entry.symbol, (event) => this.clicked(event, entry.symbol, true)));
      }
    }
  }

  pin() {
    const titles = this.table.tHead!.rows[0]!;
    const offsets = [...titles.cells].map(cell => cell.getBoundingClientRect().width);
    let offset = 0;
    for (const [i, id] of this.shown.visible.entries()) {
      if (!this.shown.locked.includes(id)) continue;
      for (const row of this.table.rows) {
        const cell = row.cells[i];
        if (!cell) continue;
        cell.classList.add("locked");
        cell.style.left = offset + "px";
      }
      offset += offsets[i]!;
    }
  }

  chartPrice(symbol: string, day: string, fetchedAt: string, quote: Quote) {
    this.overlay({ [symbol]: { ...quote, at: Date.parse(fetchedAt), day } });
  }

  setLive = (quotes: Record<string, Quote & { at: number }>) => {
    // Newer than the chart's prices, also in the evening, when the last trade is older than they are.
    const now = Date.now();
    this.overlay(Object.fromEntries(Object.entries(quotes).map(([symbol, quote]) =>
      [symbol, { ...quote, day: newYork(quote.at).day, at: Math.max(now, this.quotes.get(symbol)?.at ?? 0) }])));
  };

  overlay(quotes: Record<string, TimedQuote>) {
    const accepted = new Set<string>();
    for (const [symbol, quote] of Object.entries(quotes)) {
      const previous = this.quotes.get(symbol);
      if (previous && (quote.day < previous.day || (quote.day === previous.day && quote.at < previous.at))) continue;
      if (superseded(quote.day, this.extra.get(symbol))) continue;
      this.quotes.set(symbol, quote);
      accepted.add(symbol);
    }
    for (const row of this.table.tBodies[0]?.rows ?? []) {
      if (accepted.has(row.dataset.symbol ?? "")) this.reprice(row);
    }
  }

  /** Writes again what goes with the price. */
  reprice(row: HTMLTableRowElement) {
    const shown = this.ordered[Number(row.getAttribute("aria-rowindex")) - 2];
    if (shown?.symbol !== row.dataset.symbol || !shown) return;
    const priced = this.priced(shown), { values = {} } = priced;
    for (const [i, c] of this.fields.entries()) {
      if (c.key in values) fill(row.cells[i]!, c, values[c.key], earnedOf(priced, c.key));
    }
  }

  csv() {
    const flagged = this.ordered.some(row => row.flag);
    return tableCsv(this.ordered.map(this.priced), [...this.shown.visible, ...(flagged ? ["flag"] : [])]);
  }

  /** Every row as it stands, in a plain table for paper. */
  whole() {
    const all = el("table");
    all.append(this.table.tHead!.cloneNode(true));
    const body = all.createTBody();
    this.ordered.forEach((_, i) => this.renderRow(body.insertRow(), i));
    return all;
  }

  reload() {
    this.measuring = this.refresh();
    this.draw();
  }

  /** The stocks that have no measures yet, once the latest question about them is answered. */
  async unmeasured() {
    for (let asked; asked !== this.measuring; ) await (asked = this.measuring);
    return this.entries.map(e => e.symbol).filter(symbol => !this.extra.has(symbol));
  }

  setScores(next: (symbol: string) => Partial<Scores>) {
    this.scores = next;
    this.reload();
  }

  /** `same` where it's still the same list, and the place in it is kept. */
  setSymbols(symbols: string[], same = false) {
    const previous = new Map(this.entries.map(e => [e.symbol, e]));
    this.entries = symbols.map(symbol => previous.get(symbol) ?? { symbol });
    this.extra.clear();
    this.flags.settle();
    if (!same) this.wrap.scrollTop = 0;
    if (this.own) this.arrange();
    this.reload();
  }

  /** Forgets every value, before the same stocks are shown on another day. */
  clear() {
    this.entries = this.entries.map(({ symbol }) => ({ symbol }));
    this.quotes.clear();
    this.extra.clear();
    this.draw();
  }

  setRows(rows: Row[], own?: string) {
    this.entries = rows;
    this.extra.clear();
    this.flags.settle();
    this.sort = null;
    this.wrap.scrollTop = 0;
    this.arrange(own);
    this.reload();
  }

  update = (row: Entry) => {
    const i = this.entries.findIndex(e => e.symbol === row.symbol);
    if (i < 0) return;
    this.entries[i] = row;
    this.draw();
  };

  select(symbol: string) {
    this.selected = symbol;
    const at = this.ordered.findIndex(e => e.symbol === symbol);
    const { start, end } = this.range();
    if (at >= 0 && (at <= start || at >= end - 1)) {
      const height = this.wrap.clientHeight - this.table.tHead!.offsetHeight;
      const top = at * HEIGHT;
      this.wrap.scrollTop = Math.max(top + HEIGHT - height, Math.min(this.wrap.scrollTop, top));
      this.paint();
    }
    for (const tr of this.table.tBodies[0]?.rows ?? []) {
      if (tr.dataset.symbol) tr.setAttribute("aria-selected", String(tr.dataset.symbol === symbol));
    }
  }

  neighbour(by: number) {
    const list = this.ordered;
    const at = list.findIndex(e => e.symbol === this.selected);
    return list[at < 0 ? 0 : (at + by + list.length) % list.length]?.symbol;
  }
}

export function makeTable(table: HTMLTableElement, pick: (symbol: string) => void, flags: Flags) {
  return new StockTable(table, pick, flags);
}
