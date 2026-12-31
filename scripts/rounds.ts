// How much a later round of the same evening changes what an earlier one showed: the closes, the ratings, and who is in each ready-made list.
//   node scripts/rounds.ts EARLIER LATER
// Each is a folder with those of a night's files that `FILES` names, zipped or not, as `night.ts` leaves them in `files/` and the host hands them on.
// The log is public and gets counts: no price, no rating, and not who is in a list. By name only the stocks that had the day in one of
// the two rounds, and those whose rating moved far, as each of them needs a look.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { readTable, type ShortTable, type Table } from "../src/shared/files.ts";
import { ruleKey } from "../src/shared/measures.ts";
import { NAMES } from "../src/shared/names.ts";
import { lengthName } from "../src/shared/ready.ts";
import { READY_LISTS } from "../src/shared/ready-lists.ts";
import { fromTable, justReported, resultsExpected, screen, topRated, trendReport, type Stocks } from "../src/shared/stocks.ts";
import { TREND_REPORTS, type TrendReport } from "../src/shared/trend-reports.ts";

export const RATINGS = ["strength12", "strength6", "strength3", "combined", "earnings"] as const;
/** What the rules ask for over a length that has a file of its own. */
const LENGTHS = [...new Set([...READY_LISTS, ...Object.values(TREND_REPORTS)].flatMap(({ rules }) => rules.map(ruleKey)))].flatMap((key) => {
  const name = lengthName(key);
  return name ? [{ key, path: `period/${name}` }] : [];
});
/** All that is read of a round. */
export const FILES = ["first", "table", "reports", ...LENGTHS.map((l) => l.path)];

export interface Round {
  day: string | null;
  /** The close of each stock that has the round's day. */
  closes: ReadonlyMap<string, number>;
  /** By rating, each stock's; without those that have none. */
  ratings: Record<string, Map<string, number>>;
  /** By list, the symbols in it; null where a file lacks something that a rule asks for. */
  lists: Record<string, ReadonlySet<string> | null>;
}

/** An error of Node's own would quote the text, and with it perhaps a price. */
function read<T>(folder: string, name: string): T {
  try {
    const body = readFileSync(join(folder, name));
    return JSON.parse((body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body).toString()) as T;
  } catch {
    throw new Error(`${name} can't be read`);
  }
}

/** Only `first` names the stocks. The other table is in its order. */
function stocksIn(folder: string): Table {
  const first = readTable(read<ShortTable>(folder, "first")), table = readTable(read<ShortTable>(folder, "table"));
  if (first.asOf !== table.asOf) throw new Error("first and table are of two days");
  const lengths = LENGTHS.flatMap(({ key, path }) => (existsSync(join(folder, path)) ? Object.values(readTable(read<ShortTable>(folder, path)).columns).slice(0, 1).map((column) => [key, column] as const) : []));
  return { ...first, columns: { ...Object.fromEntries(lengths), ...table.columns, ...first.columns } };
}

const symbolsOf = ({ rows }: { rows: readonly { symbol: string }[] }) => new Set(rows.map((r) => r.symbol));

function screened(stocks: Stocks, rules: (typeof READY_LISTS)[number]["rules"]): ReadonlySet<string> | null {
  const isKnown = (key: string) => stocks.symbols.some((_, i) => stocks.value(i, key) !== undefined);
  return rules.every((rule) => isKnown(ruleKey(rule))) ? symbolsOf(screen(stocks, { rules, columns: [] })) : null;
}

export function roundIn(folder: string): Round {
  const table = stocksIn(folder), stocks = fromTable(table), listed = existsSync(join(folder, "reports")) ? read<Record<string, string[]>>(folder, "reports") : {};
  const ratingOf = (key: string) => new Map(table.symbols.flatMap((symbol, i) => { const value = stocks.value(i, key); return typeof value === "number" ? [[symbol, value] as const] : []; }));
  return {
    day: table.asOf,
    closes: new Map([...ratingOf("price")].filter(([symbol]) => stocks.value(table.symbols.indexOf(symbol), "priceDay") === table.asOf)),
    ratings: Object.fromEntries(RATINGS.map((key) => [key, ratingOf(key)])),
    lists: {
      ...Object.fromEntries(READY_LISTS.map(({ name, rules }) => [name, screened(stocks, rules)])),
      ...Object.fromEntries((Object.keys(TREND_REPORTS) as TrendReport[]).map((name) => [name, symbolsOf(trendReport(stocks, name))])),
      "top-rated": symbolsOf(topRated(stocks)), "just-reported": symbolsOf(justReported(stocks)), expected: symbolsOf(resultsExpected(stocks)),
      ...Object.fromEntries(Object.entries(listed).map(([name, symbols]) => [name, new Set(symbols)])),
    },
  };
}

/** So many are named at most. */
const NAMED = 20;
const named = (what: string, symbols: readonly string[]): string[] => (symbols.length ? [`${what}: ${symbols.slice(0, NAMED).join(", ")}${symbols.length > NAMED ? ` and ${symbols.length - NAMED} more` : ""}`] : []);
const onlyIn = (some: ReadonlyMap<string, number>, other: ReadonlyMap<string, number>) => [...some.keys()].filter((symbol) => !other.has(symbol));

/** Parts of the later close, and the most that a rounding to whole cents changes, with a little for the way numbers are stored. */
const OVER = [0.001, 0.01, 0.05], CENT = 0.00501;

function closesLine(before: Round["closes"], after: Round["closes"]): string {
  const both = [...after].flatMap(([symbol, close]) => (before.has(symbol) ? [{ close, apart: Math.abs(close - before.get(symbol)!) }] : [])), parts = both.map(({ close, apart }) => apart / close);
  const by = OVER.map((part) => `${parts.filter((x) => x > part).length} by over ${100 * part}%`).join(", ");
  return `Closes: ${both.length} in both, ${both.filter(({ apart }) => apart > 0).length} differ, ${both.filter(({ apart }) => apart > CENT).length} by more than half a cent, ${by}, at most ${(100 * parts.reduce((most, x) => Math.max(most, x), 0)).toFixed(2)}%; ${after.size - both.length} have the day only now, ${before.size - both.length} no longer`;
}

/** So many points apart, at least. */
const STEPS = [1, 2, 3, 6, 11];
/** From so many on a stock is named. */
const FAR = 6;
const movedFar = (before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>) => [...after].flatMap(([symbol, value]) => (Math.abs(value - (before.get(symbol) ?? value)) >= FAR ? [symbol] : []));

function ratingLine(key: (typeof RATINGS)[number], before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): string {
  const both = [...after].filter(([symbol]) => before.has(symbol)), apart = both.map(([symbol, value]) => Math.abs(value - before.get(symbol)!));
  const by = STEPS.map((step) => `${apart.filter((x) => x >= step).length} by ${step} or more`).join(", ");
  return `${NAMES[key].name}: ${both.length} rated in both, ${by}, at most ${apart.reduce((most, x) => Math.max(most, x), 0)}; ${after.size - both.length} newly rated, ${before.size - both.length} no longer`;
}

function listLine(name: string, before: ReadonlySet<string> | null | undefined, after: ReadonlySet<string> | null | undefined): string {
  if (!before || !after) return `${name}: can't be told, as a round lacks it`;
  const stay = [...after].filter((symbol) => before.has(symbol)).length;
  return `${name}: ${before.size} before, ${after.size} now; ${after.size - stay} came, ${before.size - stay} went`;
}

export function changes(before: Round, after: Round): string[] {
  if (before.day !== after.day) return [`Nothing to compare: the earlier round is of ${before.day ?? "no day"}, this one of ${after.day ?? "no day"}`];
  return [
    `Two rounds of ${after.day}`,
    closesLine(before.closes, after.closes),
    ...named("With the day only now", onlyIn(after.closes, before.closes)), ...named("With the day only before", onlyIn(before.closes, after.closes)),
    ...RATINGS.flatMap((key) => [ratingLine(key, before.ratings[key]!, after.ratings[key]!), ...named(`Moved by ${FAR} or more`, movedFar(before.ratings[key]!, after.ratings[key]!))]),
    ...[...new Set([...Object.keys(before.lists), ...Object.keys(after.lists)])].map((name) => listLine(name, before.lists[name], after.lists[name])),
  ];
}

if (import.meta.main) {
  const [earlier, later] = process.argv.slice(2);
  if (!earlier || !later) throw new Error("Name the folders of two rounds");
  console.log(changes(roundIn(earlier), roundIn(later)).join("\n"));
}
