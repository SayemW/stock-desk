import type { Row } from "../shared/types.ts";
import { direction, el, price, signed } from "./format.ts";

/** A stock's ratings from 1 to 99; null where there is none. */
export interface Scores {
  combined: number | null;
  strength: number | null;
  earnings: number | null;
  industry: number | null;
}

type Entry = Partial<Row> & Partial<Scores> & { symbol: string; loadFailed?: boolean };
type Key = keyof Row | keyof Scores;

const COLUMNS: { key: Key; title: string; text?: boolean; percent?: boolean; score?: boolean }[] = [
  { key: "symbol", title: "Symbol", text: true },
  { key: "name", title: "Company", text: true },
  { key: "combined", title: "Combined", score: true },
  { key: "strength", title: "RS 12M", score: true },
  { key: "earnings", title: "EPS rating", score: true },
  { key: "industry", title: "Group", score: true },
  { key: "price", title: "Price" },
  { key: "change", title: "Change", percent: true },
  { key: "volumeVsAverage", title: "Full-day volume vs 50-day", percent: true },
  { key: "offHigh", title: "Off 52-week high", percent: true },
  { key: "yearChange", title: "1 year", percent: true },
  { key: "epsChange", title: "Last qtr GAAP EPS", percent: true },
  { key: "salesChange", title: "Last qtr sales", percent: true },
];

// Keep numbers at source precision and label percentages in the header.
export function tableCsv(rows: Entry[]): string {
  const header = COLUMNS.map(c => c.title + (c.percent ? " (%)" : "")).join(",");
  const lines = rows.map(row => COLUMNS.map(c => {
    const value = row[c.key];
    if (value == null) return "";
    if (typeof value === "number") return String(value);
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

  const rated = (): Entry[] => entries.map((e) => ({ ...e, ...scores(e.symbol) }));

  function ordered(): Entry[] {
    if (!sort) return rated();
    const { key, down } = sort;
    // Rows without the value go last either way.
    return rated().sort((a, b) => {
      const x = a[key], y = b[key];
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      const order = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
      return down ? -order : order;
    });
  }

  function draw() {
    const head = el("thead");
    const titles = head.insertRow();
    for (const c of COLUMNS) {
      const mark = sort?.key === c.key ? (sort.down ? " ↓" : " ↑") : "";
      const th = el("th", c.title + mark, c.text ? { class: "text" } : {});
      th.onclick = () => {
        sort = { key: c.key, down: sort?.key === c.key ? !sort.down : !c.text };
        draw();
      };
      titles.append(th);
    }
    const body = el("tbody");
    for (const entry of ordered()) {
      const tr = body.insertRow();
      tr.setAttribute("aria-selected", String(entry.symbol === selected));
      tr.onclick = () => pick(entry.symbol);
      for (const c of COLUMNS) {
        const value = entry[c.key];
        const text = c.key === "name" && entry.loadFailed ? "Couldn't be loaded" : value === undefined ? (c.score ? "—" : "…") : value === null ? "—" : c.percent ? signed(value as number) : c.key === "price" ? price(value as number) : String(value);
        const classes = c.text ? "text" : c.percent ? direction((value as number) ?? null) : "";
        tr.append(el("td", text, classes ? { class: classes } : {}));
      }
    }
    table.replaceChildren(head, body);
  }

  return {
    csv: () => tableCsv(ordered()),
    /** Where to look up each row's ratings; call again when they change. */
    setScores(next: (symbol: string) => Partial<Scores>) {
      scores = next;
      draw();
    },
    setSymbols(symbols: string[]) {
      entries = symbols.map((symbol) => entries.find((e) => e.symbol === symbol) ?? { symbol });
      draw();
    },
    /** Whole rows in the order given, in place of what was there. */
    setRows(rows: Row[]) {
      entries = rows;
      sort = null;
      draw();
    },
    update(row: Entry) {
      entries = entries.map((e) => (e.symbol === row.symbol ? row : e));
      draw();
    },
    select(symbol: string) {
      selected = symbol;
      draw();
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
