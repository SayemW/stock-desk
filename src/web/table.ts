import { newYork } from "../shared/calendar.ts";
import { choices, editColumns, layout, type Layout } from "./columns.ts";
import { GRADES } from "../shared/measures.ts";
import type { TableValues, Value } from "../shared/measure-types.ts";
import type { Row } from "../shared/types.ts";
import { post } from "./api.ts";
import { amount, direction, el, price, signed } from "./format.ts";
import { pastDay } from "./past.ts";

/** A stock's ratings from 1 to 99; null where there is none. */
export interface Scores {
  combined: number | null;
  strength: number | null;
  earnings: number | null;
  industry: number | null;
}

type Entry = Partial<Row> & Partial<Scores> & { symbol: string; loadFailed?: boolean };
type Key = string;
const fallback: Record<string, keyof Entry> = {
  strength12: "strength", industryRating: "industry", epsChange0: "epsChange", salesChange0: "salesChange", "changeOver:12:m": "yearChange",
};
const titles: Record<string, string> = { symbol: "Symbol", name: "Company", combined: "Combined", earnings: "EPS rating", industryRating: "Group", change: "Change" };
// Where a stock stands, not how far it moved: no plus sign, and no color for up or down.
const LEVELS = new Set(["range", "closingRange", "netMargin", "operatingMargin", "grossMargin", "returnOnEquity", "dividendYield"]);
export const percentText = (key: string, x: number) => (LEVELS.has(key) ? signed(x).replace("+", "") : signed(x));
function columns(ids: string[]) {
  return ids.map(key => {
    const m = choices.get(key);
    return { key, title: titles[key] ?? m!.short + (m!.period && key !== "changeOver:12:m" ? " " + key.split(":").slice(1).join("") : ""),
      text: !m || m.kind === "text", percent: m?.unit === "%", unit: m?.unit };
  });
}
type Rated = Entry & { values?: Record<string, Value> };
function read(row: Rated, key: string) {
  // The stored growth is from before the results this row is listed for.
  if (row.awaiting && (key === "epsChange0" || key === "salesChange0")) return null;
  if (row.values && key in row.values) return row.values[key];
  return row[fallback[key] ?? key as keyof Entry];
}

// Keep numbers at source precision and label percentages in the header.
export function tableCsv(rows: Rated[], ids = layout(null).visible): string {
  const COLUMNS = columns(ids);
  const header = COLUMNS.map(c => (c.title + (c.percent ? " (%)" : "")).replace(/.*,.*/, t => '"' + t + '"')).join(",");
  const lines = rows.map(row => COLUMNS.map(c => {
    const value = read(row, c.key);
    if (value == null) return "";
    if (typeof value !== "string") return String(value);
    // Company names are external text. Keep formula-like strings literal in spreadsheets.
    const text = /^\s*[=+@-]/.test(value) ? "'" + value : value;
    return `"${text.replaceAll('"', '""')}"`;
  }).join(","));
  return [header, ...lines].join("\r\n") + "\r\n";
}


type Quote = { price: number; change: number | null };
type TimedQuote = Quote & { at: number; day: string };
type Stored = Pick<TableValues["rows"][number], "priceDay" | "partial">;

export function superseded(day: string, stored?: Stored) {
  if (!stored) return false;
  return stored.priceDay > day || (stored.priceDay === day && !stored.partial);
}

type Column = ReturnType<typeof columns>[number];
type Sort = { key: Key; down: boolean };
const HEIGHT = 25;
const BUFFER = 6;

export function rowWindow(top: number, height: number, length: number) {
  const start = Math.min(length, Math.max(0, Math.floor(top / HEIGHT)));
  const end = Math.min(length, Math.ceil((top + Math.max(0, height)) / HEIGHT));
  return { start, end };
}

function format(c: Column, value: Value | undefined) {
  if (value == null) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value;
  if (c.percent) return percentText(c.key, value);
  if (c.key === "price") return price(value);
  if (c.unit === "shares") return amount(value);
  if (c.unit === "$") return "$" + (Math.abs(value) >= 1000 ? amount(value) : price(value));
  return String(+value.toFixed(2)) + (c.unit === "x" ? "×" : "");
}

/** What rests on earnings per share, and so on an estimate where a company files none. */
const ON_EPS = /^(epsChange\d|epsGrowth|priceEarnings|peVsMarket)$/;

function fill(cell: HTMLTableCellElement, c: Column, value: Value | undefined, estimated = false) {
  const text = format(c, value);
  const mark = estimated && value != null && ON_EPS.test(c.key);
  cell.textContent = mark ? `~${text}` : text;
  cell.title = mark ? `${text}, estimated from profit and share count` : text;
  if (c.text) cell.classList.add("text");
  if (c.percent && !LEVELS.has(c.key)) {
    cell.classList.remove("up", "down");
    const color = direction((value as number) ?? null);
    if (color) cell.classList.add(color);
  }
}

export function compare(a: Rated, b: Rated, { key, down }: Sort) {
  const x = read(a, key), y = read(b, key);
  if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
  const order = choices.get(key)?.kind === "grade" ? GRADES.indexOf(String(x)) - GRADES.indexOf(String(y))
    : typeof x === "string" ? x.localeCompare(String(y)) : Number(x) - Number(y);
  return down ? -order : order;
}

function spacer(body: HTMLTableSectionElement, count: number) {
  if (!count) return;
  const tr = body.insertRow();
  tr.setAttribute("aria-hidden", "true");
  tr.style.height = count * HEIGHT + "px";
}

function withQuote(row: Rated, quote?: Quote): Rated {
  return quote ? { ...row, values: { ...row.values, price: quote.price, change: quote.change } } : row;
}

class StockTable {
  entries: Entry[] = [];
  ordered: Rated[] = [];
  selected = "";
  sort: Sort | null = null;
  scores: (symbol: string) => Partial<Scores> = () => ({});
  view = layout(localStorage.getItem("stock-columns"));
  fields = columns(this.view.visible);
  extra = new Map<string, TableValues["rows"][number]>();
  quotes = new Map<string, TimedQuote>();
  generation = 0;
  count = document.querySelector<HTMLElement>("#row-count")!;
  table: HTMLTableElement;
  wrap: HTMLElement;
  pick: (symbol: string) => void;
  visibleKey = "";
  first = -1;
  last = -1;

  constructor(table: HTMLTableElement, pick: (symbol: string) => void) {
    this.table = table;
    this.wrap = table.parentElement!;
    this.pick = pick;
    table.style.tableLayout = "fixed";
    this.wrap.style.overflowAnchor = "none";
    this.wrap.addEventListener("scroll", () => this.paint());
    new ResizeObserver(() => this.paint(true)).observe(this.wrap);
    document.querySelector<HTMLButtonElement>("#columns")!.onclick = () => editColumns(this.view, next => this.configure(next));
    this.header();
  }

  configure(next: Layout) {
    this.view = next;
    this.fields = columns(next.visible);
    if (this.sort && !next.visible.includes(this.sort.key)) this.sort = null;
    this.header();
    this.reload();
  }

  header() {
    const head = el("thead");
    const titles = head.insertRow();
    for (const c of this.fields) {
      const mark = this.sort?.key === c.key ? (this.sort.down ? " ↓" : " ↑") : "";
      const th = el("th", c.title + mark, c.text ? { class: "text" } : {});
      th.title = choices.get(c.key)?.name ?? c.title;
      th.style.width = (c.text && c.key !== "symbol" ? 210 : Math.max(82, 32 + c.title.length * 8)) + "px";
      th.onclick = () => {
        this.sort = { key: c.key, down: this.sort?.key === c.key ? !this.sort.down : !c.text };
        this.wrap.scrollTop = 0;
        this.header();
        this.draw();
      };
      titles.append(th);
    }
    this.table.tHead = head;
  }

  async refresh() {
    const request = ++this.generation;
    const symbols = this.entries.map(e => e.symbol);
    const ids = this.view.visible.filter(id => choices.has(id));
    this.count.removeAttribute("title");
    this.count.textContent = symbols.length + (symbols.length === 1 ? " stock" : " stocks");
    if (!symbols.length) return;
    try {
      const result = await post<TableValues>("values", { symbols, ids });
      if (this.generation !== request) return;
      this.extra = new Map(result.rows.map(row => [row.symbol, row]));
      for (const [symbol, quote] of this.quotes) {
        if (superseded(quote.day, this.extra.get(symbol))) this.quotes.delete(symbol);
      }
      if (pastDay()) this.count.textContent += " · as of " + result.asOf;
      else if (result.updated && result.rows.length) {
        const updated = new Date(result.updated);
        const stamp = updated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        const today = updated.toDateString() === new Date().toDateString();
        this.count.textContent += " · updated " + (today ? stamp : updated.toLocaleDateString());
        this.count.title = "Measures updated " + updated.toLocaleString();
      }
      this.draw();
    } catch {
      if (this.generation === request) this.count.textContent += " · measures unavailable";
    }
  }

  draw() {
    this.ordered = this.entries.map(e => {
      const row = this.extra.get(e.symbol);
      const rated = { ...e, ...this.scores(e.symbol), ...(row && { name: row.name, values: row.values, loadFailed: false }) };
      return withQuote(rated, this.quotes.get(e.symbol));
    });
    const sort = this.sort;
    if (sort) this.ordered.sort((a, b) => compare(a, b, sort));
    this.table.setAttribute("aria-rowcount", String(this.ordered.length + 1));
    this.paint(true);
  }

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
    this.pin();
  }

  renderRow(tr: HTMLTableRowElement, index: number) {
    const row = this.ordered[index]!;
    const entry = withQuote(row, this.quotes.get(row.symbol));
    tr.dataset.symbol = entry.symbol;
    tr.style.height = HEIGHT + "px";
    tr.setAttribute("aria-rowindex", String(index + 2));
    tr.setAttribute("aria-selected", String(entry.symbol === this.selected));
    tr.onclick = () => this.pick(entry.symbol);
    for (const c of this.fields) {
      const cell = tr.insertCell();
      cell.style.overflow = "hidden";
      cell.style.textOverflow = "ellipsis";
      fill(cell, c, c.key === "name" && entry.loadFailed ? "Couldn't be loaded" : read(entry, c.key), !!(entry.values?.epsEstimated ?? entry.epsEstimated));
    }
  }

  pin() {
    const titles = this.table.tHead!.rows[0]!;
    const offsets = [...titles.cells].map(cell => cell.getBoundingClientRect().width);
    let offset = 0;
    for (const [i, id] of this.view.visible.entries()) {
      if (!this.view.locked.includes(id)) continue;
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
    this.overlay(Object.fromEntries(Object.entries(quotes).map(([symbol, quote]) =>
      [symbol, { ...quote, day: newYork(quote.at).day }])));
  };

  overlay(quotes: Record<string, TimedQuote>) {
    const accepted = new Map<string, TimedQuote>();
    for (const [symbol, quote] of Object.entries(quotes)) {
      const previous = this.quotes.get(symbol);
      if (previous && (quote.day < previous.day || (quote.day === previous.day && quote.at < previous.at))) continue;
      if (superseded(quote.day, this.extra.get(symbol))) continue;
      this.quotes.set(symbol, quote);
      accepted.set(symbol, quote);
    }
    for (const row of this.table.tBodies[0]?.rows ?? []) {
      const quote = accepted.get(row.dataset.symbol ?? "");
      if (!quote) continue;
      for (const [i, c] of this.fields.entries()) {
        if (c.key === "price" || c.key === "change") fill(row.cells[i]!, c, quote[c.key]);
      }
    }
  }

  csv() {
    return tableCsv(this.ordered.map(row => withQuote(row, this.quotes.get(row.symbol))), this.view.visible);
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
    void this.refresh();
    this.draw();
  }

  setScores(next: (symbol: string) => Partial<Scores>) {
    this.scores = next;
    this.reload();
  }

  setSymbols(symbols: string[]) {
    const previous = new Map(this.entries.map(e => [e.symbol, e]));
    this.entries = symbols.map(symbol => previous.get(symbol) ?? { symbol });
    this.extra.clear();
    this.wrap.scrollTop = 0;
    this.reload();
  }

  /** Forgets every value, before the same stocks are shown on another day. */
  clear() {
    this.entries = this.entries.map(({ symbol }) => ({ symbol }));
    this.quotes.clear();
    this.extra.clear();
    this.draw();
  }

  setRows(rows: Row[]) {
    this.entries = rows;
    this.extra.clear();
    this.sort = null;
    this.wrap.scrollTop = 0;
    this.header();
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

export function makeTable(table: HTMLTableElement, pick: (symbol: string) => void) {
  return new StockTable(table, pick);
}
