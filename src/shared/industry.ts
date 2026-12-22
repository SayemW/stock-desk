// The industry groups as the Industry panel and the table show them. All of it is worked out from
// rows of stocks and of groups, so that a server and a browser can do it alike.
import { GRADES } from "./measures.ts";
import type { Value } from "./measure-types.ts";

/** What there is to say about one group. Changes are its index's, in percent. */
export interface GroupRow {
  /** What its index goes by on the chart. */
  symbol: string;
  name: string;
  sector: string;
  /** 1 is the strongest; null where the group has too few stocks to rank. */
  rank: number | null;
  /** The Group RS Rating, 1 to 99. */
  rating: number | null;
  /** The rank a week and three months ago. */
  weekAgo: number | null;
  quarterAgo: number | null;
  change: number | null;
  yearChange: number | null;
  halfYearChange: number | null;
  stocks: number;
  /** Of its stocks together, each company once; null where none is known. */
  marketValue: number | null;
  newHighs: number;
  newLows: number;
}

/** GET /api/groups: strongest first, those not ranked last. */
export interface Groups {
  groups: GroupRow[];
  /** The latest day of the prices that `change` and the others are from; null before there are any. */
  asOf: string | null;
  /** False while the download is unfinished, when ranks may still change. */
  complete: boolean;
}

export interface Place {
  measure: PlaceId;
  /** 1 is the best; null for a stock without a value. */
  place: number | null;
  /** How many of the group have a value. */
  of: number;
}

/** GET /api/industry/SYMBOL: null for a stock in no group. */
export interface InGroup {
  group: string;
  places: Place[];
}

/** A stock with some of its measures. */
export interface StockRow {
  symbol: string;
  name: string;
  values: Record<string, Value>;
}

/** What a stock is compared by within its group, in the panel's order. */
export const PLACES = ["earnings", "strength12", "pressure", "business", "combined"] as const;
export type PlaceId = (typeof PLACES)[number];

const PREFIX = "^G-";

/** Whether it's the index of one of our groups, and not a stock or an index of the market. */
export const isGroup = (symbol: string) => symbol.startsWith(PREFIX);

export const groupSymbol = (name: string) => PREFIX + name.toUpperCase().replace(/[^A-Z0-9]+/g, "-");

/** The higher the better, for letters too; null for none. */
function worth(value: Value | undefined): number | null {
  if (typeof value === "number") return value;
  const at = typeof value === "string" ? GRADES.indexOf(value) : -1;
  return at < 0 ? null : -at;
}

/** Where a stock stands among the stocks of its group, by each of `PLACES`. Equals share the better place. */
export function placesOf(symbol: string, group: readonly StockRow[]): Place[] {
  return PLACES.map((measure) => {
    const all = group.flatMap((row) => worth(row.values[measure]) ?? []);
    const own = worth(group.find((row) => row.symbol === symbol)?.values[measure]);
    return { measure, place: own === null ? null : 1 + all.filter((other) => other > own).length, of: all.length };
  });
}

/** The best Composite Rating first; of equals the stronger, and those without one last. */
export function bestFirst<T extends StockRow>(rows: readonly T[]): T[] {
  const by = (id: string) => (a: T, b: T) => (worth(b.values[id]) ?? -1) - (worth(a.values[id]) ?? -1);
  return rows.toSorted((a, b) => by("combined")(a, b) || by("strength12")(a, b) || a.symbol.localeCompare(b.symbol));
}

/** The groups of a sector, the best Group RS Rating first. */
export const ofSector = (groups: readonly GroupRow[], sector: string) =>
  groups.filter((g) => g.sector === sector).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.name.localeCompare(b.name));

/** The reports that hold a group's or a sector's stocks go by these names. */
export const stocksOfGroup = (name: string) => `group:${name}`;
export const stocksOfSector = (name: string) => `sector:${name}`;

/** Which group or sector such a report is about; null for any other report. */
export function readStocksOf(report: string): { kind: "group" | "sector"; name: string } | null {
  const [, kind, name] = /^(group|sector):(.+)$/.exec(report) ?? [];
  return kind && name ? { kind: kind as "group" | "sector", name } : null;
}
