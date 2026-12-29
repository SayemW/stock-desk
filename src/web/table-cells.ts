// What the table's cells say: which value a column shows, how it is written and sorted.
import { GRADES, isOnItsWay } from "../shared/measures.ts";
import { lossKey, officialKey, yearKey, type Value } from "../shared/measure-types.ts";
import type { Row } from "../shared/types.ts";
import { choices, GROUP_COLUMNS } from "./columns.ts";
import { ADJ, FROM_LOSS, LOSS, officially, YEAR } from "./eps-mark.ts";
import { amount, direction, price, signed } from "./format.ts";

/** A stock's ratings from 1 to 99; null where there is none. */
export interface Scores {
  combined: number | null;
  strength: number | null;
  earnings: number | null;
}

export type Entry = Partial<Row> & Partial<Scores> & { symbol: string; loadFailed?: boolean | "unlisted"; flag?: number | null };
type Key = string;
const fallback: Record<string, keyof Entry> = {
  strength12: "strength", epsChange0: "epsChange", salesChange0: "salesChange", "changeOver:12:m": "yearChange",
};
const titles: Record<string, string> = { symbol: "Symbol", name: "Company", change: "Change", flag: "Flag" };
// Where a stock stands, not how far it moved: no plus sign, and no color for up or down.
const LEVELS = new Set(["range", "closingRange", "netMargin", "operatingMargin", "grossMargin", "returnOnEquity", "dividendYield"]);
export const percentText = (key: string, x: number) => (LEVELS.has(key) ? signed(x).replace("+", "") : signed(x));
export function columns(ids: string[]) {
  return ids.map(key => {
    const m = choices.get(key);
    return { key, title: titles[key] ?? m!.short + (m!.period && key !== "changeOver:12:m" ? " " + key.split(":").slice(1).join("") : ""),
      text: !m || m.kind === "text", percent: m?.unit === "%", unit: m?.unit };
  });
}
/** The same where the rows are industry groups. */
export const groupColumns = () => [...GROUP_COLUMNS].map(([key, { short, kind, unit }]) =>
  ({ key, title: short, text: kind === "text", percent: unit === "%", unit }));
export type Rated = Entry & { values?: Record<string, Value>; /** Its volume, highs and lows are still on their way. */ closesOnly?: true };
/** During the first download, while what goes by all stocks isn't there. */
export const first = { on: false };
export function read(row: Rated, key: string) {
  // The stored growth is from before the results this row is listed for.
  if (row.awaiting && (key === "epsChange0" || key === "salesChange0")) return null;
  if (row.values && key in row.values) return row.values[key];
  return row[fallback[key] ?? key as keyof Entry];
}

export type Column = ReturnType<typeof columns>[number];

/** In pixels; beside a symbol are its box and its flag. */
export function widthOf({ key, title, text }: Column) {
  if (key === "symbol") return 100;
  return text ? 210 : Math.max(82, 28 + title.length * 7);
}

export type Sort = { key: Key; down: boolean };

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

/** What a row says of the earnings under a column. */
export interface Earned {
  estimated?: boolean;
  /** A change from a loss. */
  fromLoss?: boolean;
  /** Of the last fiscal year, where others have the latest quarter's. */
  ofYear?: boolean;
  /** The value by the official figures; only there where the one shown is by adjusted ones. */
  official?: Value;
  /** Without a value, it's still on its way. */
  loading?: boolean;
}

function isLoading(key: Key, closesOnly: Rated["closesOnly"], values: Rated["values"]): boolean {
  const about = choices.get(key);
  return about?.needs === "all" ? first.on : !!closesOnly && !!about && isOnItsWay(about, values?.marketValue);
}

export function earnedOf({ values, epsEstimated, epsFromLoss, epsOfficial, closesOnly }: Rated, key: Key): Earned {
  const stored = values?.[officialKey(key)], official = stored === undefined && key === "epsChange0" ? epsOfficial : stored;
  // The values asked for go before the row's own.
  const fromLoss = values && key in values ? values[lossKey(key)] === true : key === "epsChange0" && !!epsFromLoss;
  return { estimated: !!(values?.epsEstimated ?? epsEstimated), fromLoss, ofYear: values?.[yearKey(key)] === true, ...(isLoading(key, closesOnly, values) && { loading: true }), ...(official !== undefined && { official }) };
}

/** A cell's text, and what it says for the pointer. */
function written(c: Column, value: Value | undefined, { estimated, fromLoss, ofYear, official, loading }: Earned): { text: string; title: string } {
  if (value == null && official === undefined) return { text: "—", title: loading ? "Still loading" : "—" };
  if (ofYear) return { text: YEAR + format(c, value), title: `${format(c, value)}, of the last fiscal year: there's none for a recent quarter` };
  const text = (fromLoss && value != null ? LOSS : "") + format(c, value), about = fromLoss ? `. ${FROM_LOSS}` : "";
  if (official !== undefined) return { text: ADJ + text, title: officially(format(c, official)) + about };
  const guess = c.key === "expected";
  if (!guess && !(estimated && ON_EPS.test(c.key))) return { text, title: text + about };
  return { text: `~${text}`, title: `${text}, estimated from ${guess ? "the day of last year's results" : "profit and share count"}${about}` };
}

export function fill(cell: HTMLTableCellElement, c: Column, value: Value | undefined, earned: Earned = {}) {
  const { text, title } = written(c, value, earned);
  cell.textContent = text;
  cell.title = title;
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
