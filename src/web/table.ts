import { choices, editColumns, layout } from "./columns.ts";
import type { ScreenResult, Value } from "../shared/measure-types.ts";
import type { Row } from "../shared/types.ts";
import { amount, direction, el, price, signed } from "./format.ts";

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

export function makeTable(table: HTMLTableElement, pick: (symbol: string) => void) {
  let entries: Entry[] = [];
  let selected = "";
  let sort: { key: Key; down: boolean } | null = null;
  let scores: (symbol: string) => Partial<Scores> = () => ({});

  let view = layout(localStorage.getItem("stock-columns"));
  let extra = new Map<string, ScreenResult["rows"][number]>();
  let generation = 0;
  const count = document.querySelector<HTMLElement>("#row-count")!;
  async function refresh() {
    const request = ++generation;
    const symbols = entries.map(e => e.symbol);
    const ids = view.visible.filter(id => choices.has(id));
    count.textContent = symbols.length + (symbols.length === 1 ? " stock" : " stocks");
    if (!symbols.length) return;
    try {
      const response = await fetch("/api/values", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbols, ids }) });
      if (!response.ok) throw new Error();
      const result: Pick<ScreenResult, "updated" | "rows"> = await response.json();
      if (generation !== request) return;
      extra = new Map(result.rows.map(row => [row.symbol, row]));
      if (result.updated && result.rows.length) count.textContent += " · updated " + new Date(result.updated).toLocaleString();
      draw();
    } catch {
      if (generation === request) count.textContent += " · measures unavailable";
    }
  }
  document.querySelector<HTMLButtonElement>("#columns")!.onclick = () => editColumns(view, next => {
    view = next;
    if (sort && !view.visible.includes(sort.key)) sort = null;
    draw();
    void refresh();
  });
  const rated = (): Rated[] => entries.map(e => {
    const row = extra.get(e.symbol);
    return { ...e, ...scores(e.symbol), ...(row && { name: row.name, values: row.values, loadFailed: false }) };
  });

  function ordered(): Rated[] {
    if (!sort) return rated();
    const { key, down } = sort;
    // Rows without the value go last either way.
    return rated().sort((a, b) => {
      const x = read(a, key), y = read(b, key);
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      const order = typeof x === "string" ? x.localeCompare(String(y)) : Number(x) - Number(y);
      return down ? -order : order;
    });
  }

  function draw() {
    const COLUMNS = columns(view.visible);
    const head = el("thead");
    const titles = head.insertRow();
    for (const c of COLUMNS) {
      const mark = sort?.key === c.key ? (sort.down ? " ↓" : " ↑") : "";
      const th = el("th", c.title + mark, c.text ? { class: "text" } : {});
      th.title = choices.get(c.key)?.name ?? c.title;
      th.onclick = () => {
        sort = { key: c.key, down: sort?.key === c.key ? !sort.down : !c.text };
        draw();
      };
      titles.append(th);
    }
    const body = el("tbody");
    for (const entry of ordered()) {
      const tr = body.insertRow();
      tr.dataset.symbol = entry.symbol;
      tr.setAttribute("aria-selected", String(entry.symbol === selected));
      tr.onclick = () => pick(entry.symbol);
      for (const c of COLUMNS) {
        const value = read(entry, c.key);
        const text = c.key === "name" && entry.loadFailed ? "Couldn't be loaded"
          : value == null ? "—" : typeof value === "boolean" ? value ? "Yes" : "No"
          : typeof value === "string" ? value : c.percent ? percentText(c.key, value)
          : c.key === "price" ? price(value) : c.unit === "shares" ? amount(value)
          : c.unit === "$" ? "$" + (Math.abs(value) >= 1000 ? amount(value) : price(value))
          : String(+value.toFixed(2)) + (c.unit === "x" ? "×" : "");
        const classes = c.text ? "text" : c.percent && !LEVELS.has(c.key) ? direction((value as number) ?? null) : "";
        tr.append(el("td", text, { class: classes, title: text }));
      }
    }
    table.replaceChildren(head, body);
    pin();
  }

  /** Puts each locked column where the ones before it end. */
  function pin() {
    const titles = table.tHead?.rows[0];
    if (!titles) return;
    let offset = 0;
    for (const [i, id] of view.visible.entries()) {
      if (!view.locked.includes(id)) continue;
      for (const row of table.rows) {
        const cell = row.cells[i]!;
        cell.classList.add("locked");
        cell.style.left = offset + "px";
      }
      offset += titles.cells[i]!.getBoundingClientRect().width;
    }
  }

  // The columns widen with the window.
  new ResizeObserver(pin).observe(table);

  return {
    csv: () => tableCsv(ordered(), view.visible),
    /** Where to look up each row's ratings; call again when they change. */
    setScores(next: (symbol: string) => Partial<Scores>) {
      scores = next;
      void refresh();
      draw();
    },
    setSymbols(symbols: string[]) {
      extra.clear();
      entries = symbols.map((symbol) => entries.find((e) => e.symbol === symbol) ?? { symbol });
      void refresh();
      draw();
    },
    /** Whole rows in the order given, in place of what was there. */
    setRows(rows: Row[]) {
      entries = rows;
      extra.clear();
      sort = null;
      void refresh();
      draw();
    },
    update(row: Entry) {
      entries = entries.map((e) => (e.symbol === row.symbol ? row : e));
      draw();
    },
    select(symbol: string) {
      selected = symbol;
      table.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected", "false");
      for (const tr of table.tBodies[0]?.rows ?? []) {
        if (tr.dataset.symbol === selected) { tr.setAttribute("aria-selected", "true"); break; }
      }
      table.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    },
    /** The symbol `by` rows from the selected one, going round at the ends. */
    neighbour(by: number): string | undefined {
      const list = ordered();
      const at = list.findIndex((e) => e.symbol === selected);
      return list[at < 0 ? 0 : (at + by + list.length) % list.length]?.symbol;
    },
  };
}
