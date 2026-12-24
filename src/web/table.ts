import { newYork } from "../shared/calendar.ts";
import { atPrice, type LiveQuote, type Stored as StoredValues } from "../shared/live.ts";
import { sayGone } from "./gone-columns.ts";
import { choices, GROUP_COLUMNS, layout, withColumn, type Layout } from "./columns.ts";
import type { TableValues } from "../shared/measure-types.ts";
import type { StockRow } from "../shared/industry.ts";
import type { Row } from "../shared/types.ts";
import { post } from "./api.ts";
import { own } from "./keep.ts";
import { rearranged } from "./parts.ts";
import type { Flags } from "./flags.ts";
import { rowPicks } from "./picking.ts";
import { loadLater } from "./build.ts";
import { el } from "./format.ts";
import { pastDay } from "./past.ts";
import { columns, compare, earnedOf, fill, groupColumns, read, type Entry, type Rated, type Scores, type Sort, widthOf } from "./table-cells.ts";
import { BUFFER, HEIGHT, rowWindow, spacer } from "./table-window.ts";
import { tint } from "./tint.ts";

type Quote = Omit<LiveQuote, "at">;
type TimedQuote = Quote & { at: number; day: string };
type Stored = Pick<TableValues["rows"][number], "priceDay" | "partial">;

export function superseded(day: string, stored?: Stored) {
  if (!stored) return false;
  return stored.priceDay > day || (stored.priceDay === day && !stored.partial);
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
  view = sayGone(layout(own.getItem("stock-columns")));
  shown = this.view;
  own: string | undefined;
  /** The rows are industry groups, which have columns of their own. */
  groups = false;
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
  picks: ReturnType<typeof rowPicks>;
  visibleKey = "";
  /** Newer figures wait to be sorted by until the pointer is off the table. */
  held = false;
  first = -1;
  last = -1;

  constructor(table: HTMLTableElement, pick: (symbol: string) => void, flags: Flags) {
    this.table = table;
    this.flags = flags;
    this.wrap = table.parentElement!;
    this.picks = rowPicks({ table, order: () => (this.groups ? [] : this.ordered.map(row => row.symbol)), open: () => this.selected });
    this.pick = pick;
    table.style.tableLayout = "fixed";
    this.wrap.style.overflowAnchor = "none";
    this.wrap.addEventListener("scroll", () => this.paint());
    this.wrap.addEventListener("mouseleave", () => { if (this.held) this.draw(); });
    new ResizeObserver(() => this.paint(true)).observe(this.wrap);
    document.querySelector<HTMLButtonElement>("#columns")!.onclick = () => void loadLater().then(({ editColumns }) => editColumns(this.view, next => this.configure(next)), () => alert("The server didn't answer. Please try again."));
    flags.attach({
      symbols: () => this.entries.map(e => e.symbol),
      redraw: () => { this.header(); this.draw(); },
      sort: () => this.sortBy({ key: "flag", down: false }),
    });
    own.on("stock-columns", (value) => this.configure(layout(value)));
    this.header();
  }

  configure(next: Layout) {
    this.view = sayGone(next);
    this.arrange(this.own);
    this.reload();
    rearranged();
  }

  /** Sets the columns up again, with the report's `own` if it has one. */
  arrange(own?: string) {
    this.own = own;
    this.shown = this.groups ? { visible: [...GROUP_COLUMNS.keys()], locked: ["rank", "group"] } : withColumn(this.view, own);
    this.fields = this.groups ? groupColumns() : columns(this.shown.visible);
    if (this.sort && this.sort.key !== "flag" && !this.shown.visible.includes(this.sort.key)) this.sort = null;
    this.header();
  }

  header() {
    const head = el("thead");
    const titles = head.insertRow();
    for (const c of this.fields) {
      const mark = this.sort?.key === c.key ? (this.sort.down ? " ↓" : " ↑") : "";
      const th = el("th", c.title + mark, c.text ? { class: "text" } : {});
      th.title = (this.groups ? GROUP_COLUMNS : choices).get(c.key)?.name ?? c.title;
      th.style.width = widthOf(c) + "px";
      th.onclick = () => this.sortBy({ key: c.key, down: this.sort?.key === c.key ? !this.sort.down : !c.text });
      titles.append(th);
      if (c.key !== "symbol") continue;
      this.flags.heading(th);
      this.picks.heading(th);
    }
    this.table.tHead = head;
    this.picks.show();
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
    this.counted = symbols.length + (this.groups ? " group" : " stock") + (symbols.length === 1 ? "" : "s");
    this.showCount();
    // Groups come with all their figures.
    if (!symbols.length || this.groups) return;
    try {
      const result = await post<TableValues>("values", { symbols, ids });
      if (this.generation !== request) return;
      const hadSome = this.extra.size > 0;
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
      this.draw(hadSome);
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

  /** `calm` where only figures are new: the rows then keep their places under the pointer. */
  draw(calm = false) {
    const places = new Map(this.ordered.map((row, i) => [row.symbol, i]));
    this.ordered = this.entries.filter(e => this.flags.shows(e.symbol)).map(e => {
      const row = this.extra.get(e.symbol);
      const rated = { ...e, flag: this.flags.of(e.symbol), ...this.scores(e.symbol), ...(row && { name: row.name, values: row.values, closesOnly: row.closesOnly, loadFailed: false }) };
      return this.priced(rated);
    });
    const sort = this.sort;
    this.held = calm && !!sort && this.wrap.matches(":hover") && places.size === this.ordered.length && this.ordered.every((row) => places.has(row.symbol));
    if (this.held) this.ordered.sort((a, b) => places.get(a.symbol)! - places.get(b.symbol)!);
    else if (sort) this.ordered.sort((a, b) => compare(a, b, sort));
    this.showCount();
    this.picks.drawn();
    this.table.setAttribute("aria-rowcount", String(this.ordered.length + 1));
    this.paint(true);
  }

  priced = (row: Rated) => withQuote(row, this.extra.get(row.symbol), this.quotes.get(row.symbol));

  range() {
    return rowWindow(this.wrap.scrollTop, this.wrap.clientHeight - this.table.tHead!.offsetHeight, this.ordered.length);
  }

  /** The rows in view, and after them so many more: those below, or above where it's less than 0. */
  visible = (more = 0) => {
    const { start, end } = this.range(), beyond = more < 0 ? this.ordered.slice(Math.max(0, start + more), start) : this.ordered.slice(end, end + more);
    return [...this.ordered.slice(start, end), ...beyond].map(row => row.symbol);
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
    this.picks.show();
    this.pin();
  }

  renderRow(tr: HTMLTableRowElement, index: number) {
    const row = this.ordered[index]!;
    const entry = this.priced(row);
    tr.dataset.symbol = entry.symbol;
    tr.style.height = HEIGHT + "px";
    tr.setAttribute("aria-rowindex", String(index + 2));
    tr.setAttribute("aria-selected", String(entry.symbol === this.selected));
    tr.onclick = (event) => { if (!this.picks.clicked(event, entry.symbol)) this.pick(entry.symbol); };
    for (const c of this.fields) {
      const cell = tr.insertCell();
      cell.style.overflow = "hidden";
      cell.style.textOverflow = "ellipsis";
      fill(cell, c, c.key === "name" && entry.loadFailed ? "Couldn't be loaded" : read(entry, c.key), earnedOf(entry, c.key));
      if (c.key !== "symbol") continue;
      this.flags.mark(cell, entry.symbol);
      this.picks.row(cell, entry.symbol);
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
    /** Those with a newer price, and what it was before. */
    const accepted = new Map<string, number | undefined>();
    for (const [symbol, quote] of Object.entries(quotes)) {
      const previous = this.quotes.get(symbol);
      if (previous && (quote.day < previous.day || (quote.day === previous.day && quote.at < previous.at))) continue;
      if (superseded(quote.day, this.extra.get(symbol))) continue;
      this.quotes.set(symbol, quote);
      accepted.set(symbol, previous?.price);
    }
    for (const row of this.table.tBodies[0]?.rows ?? []) {
      const symbol = row.dataset.symbol ?? "";
      if (!accepted.has(symbol)) continue;
      this.reprice(row);
      const cell = row.cells[this.fields.findIndex((c) => c.key === "price")];
      if (cell) tint(cell, accepted.get(symbol), this.quotes.get(symbol)!.price);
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

  /** Every row with its latest price, for a file. */
  rows = () => this.ordered.map(this.priced);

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
    this.measuring = this.refresh();
    this.draw(true);
  }

  /** `same` where it's still the same list, and the place in it is kept. */
  setSymbols(symbols: string[], same = false) {
    const previous = new Map(this.entries.map(e => [e.symbol, e]));
    this.entries = symbols.map(symbol => previous.get(symbol) ?? { symbol });
    this.extra.clear();
    this.flags.settle();
    if (!same) this.wrap.scrollTop = 0;
    this.leaveGroups();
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

  leaveGroups() {
    if (!this.groups) return;
    this.groups = false;
    this.sort = null;
    this.arrange();
  }

  /** Industry groups in place of stocks, in the order given. */
  setGroups(rows: readonly StockRow[]) {
    this.groups = true;
    this.fillWith(rows);
  }

  setRows(rows: Row[], own?: string) {
    this.groups = false;
    this.fillWith(rows, own);
  }

  fillWith(rows: readonly Entry[], own?: string) {
    this.entries = [...rows];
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
