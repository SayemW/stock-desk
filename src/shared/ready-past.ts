// The file of a past day. It is made once and never changed, so what was split since is worked in when it's read.
import { readTable, type ShortTable, type Table } from "./files.ts";
import { MEASURES } from "./measures.ts";
import type { Split } from "./types.ts";

/** The reports that go by more than the table has. The others are worked out from the table. */
export const LISTED = ["new-highs", "volume-leaders"] as const;
/** Their stocks, in the reports' order. */
export type ListedReports = Record<(typeof LISTED)[number], string[]>;

export interface PastFile {
  /** Names its own stocks: they aren't the ones of today. */
  table: ShortTable;
  reports: ListedReports;
  /** The latest day whose splits are in its prices already. */
  splitsTo: string;
}

/** Every split since the first past day, by symbol. */
export type SplitsFile = Record<string, [date: string, ratio: number][]>;

export const splitsFile = (stocks: Iterable<{ symbol: string; splits: readonly Split[] }>, from: string): SplitsFile =>
  Object.fromEntries([...stocks].flatMap(({ symbol, splits }) => {
    const later = splits.filter((s) => s.date > from).map((s): [string, number] => [s.date, s.ratio]);
    return later.length ? [[symbol, later] as const] : [];
  }));

/** What is counted in shares grows with a split, and the price falls. All else stays. */
const POWER = new Map<string, 1 | -1>([["price", -1], ...MEASURES.filter((m) => m.unit === "shares").map((m) => [m.id, 1] as const)]);

export function readPast({ table, splitsTo }: PastFile, splits: SplitsFile): Table {
  const read = readTable(table);
  const ratios = read.symbols.map((symbol) => (Object.hasOwn(splits, symbol) ? splits[symbol]! : []).reduce((product, [date, ratio]) => (date > splitsTo ? product * ratio : product), 1));
  if (ratios.every((ratio) => ratio === 1)) return read;
  const columns = Object.entries(read.columns).map(([key, values]) => {
    const power = POWER.get(key);
    return [key, power ? values.map((v, i) => (typeof v === "number" ? v * ratios[i]! ** power : v)) : values] as const;
  });
  return { ...read, columns: Object.fromEntries(columns) };
}
