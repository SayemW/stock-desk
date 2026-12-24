// The same day made in two ways, each file and each number of one held against the other:
//   node scripts/same-night.ts NIGHT OTHER_NIGHT
// Both are folders as `night.ts` leaves them. What it says has no price in it, so a public log may have it: for each kind of
// number that isn't always the same how many differ, by how much in percent, and some of the stocks.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { readBars, readTable, type ShortBars, type ShortTable } from "../src/shared/files.ts";

type Leaf = string | number | boolean | null;
/** How far apart a stock's numbers are: as a share of the larger, and in points, which are said for ratings and ranks alone. */
interface Far { share: number; points: number }
export interface Kind { close: number; differ: number; onlyFirst: number; onlySecond: number; most: number; who: Map<string, Far> }
export type Kinds = Map<string, Kind>;
interface Place { kind: string; at: string }

/** When something was made or fetched says nothing about the day. */
const TIMES = new Set(["updated", "fetchedAt"]);
/** What tells an entry of a list from the others, so that one more at the start doesn't move them all. */
const NAMES = ["symbol", "time", "date", "end", "day"];
/** A symbol or a day as a key: there is one for each stock or day, and they are all of one kind. */
const isEntry = (key: string) => /^\d{4}-\d\d-\d\d/.test(key) || /^[\^A-Z][A-Z0-9.=-]*$/.test(key);
/** Two numbers this near each other, as a share of the larger, differ by rounding. */
const ROUNDING = 1e-4;
/** So many stocks are named for each kind, those furthest apart first. What Yahoo gives at another moment can differ for nearly all. */
const NAMED = 200;
/**
 * The numbers whose difference may be said in points, by the last word of their kind. Never a price: its difference and
 * the percent together would give it away.
 */
const RATINGS = new Set(["combined", "earnings", "strength12", "strength6", "strength3", "steadiness", "groupRank", "groupRankGain", "rank"]);

const isBars = (value: object): value is ShortBars => "later" in value && "close" in value;
const isTable = (value: object): value is ShortTable => "columns" in value && "symbols" in value;

/** The table by stock and column. Only `first` names the stocks, and the other tables are in its order. */
function byStock(short: ShortTable, order: readonly string[]) {
  const { columns, symbols, asOf } = readTable(short), names = symbols.length ? symbols : order;
  return { asOf, columns: Object.fromEntries(names.map((symbol, i) => [symbol, Object.fromEntries(Object.entries(columns).map(([key, values]) => [key, values[i] ?? null]))])) };
}

function* entries(value: object): Generator<[string, unknown, boolean]> {
  if (!Array.isArray(value)) {
    for (const [key, one] of Object.entries(value)) if (!TIMES.has(key)) yield [key, one, isEntry(key)];
    return;
  }
  const name = NAMES.find((n) => value.every((one) => typeof one === "object" && one !== null && n in one)), seen = new Map<string, number>();
  for (const [i, one] of value.entries()) {
    const key = name ? String((one as Record<string, unknown>)[name]) : String(i), before = seen.get(key) ?? 0;
    seen.set(key, before + 1);
    // Two of one day would hide each other.
    yield [before ? `${key} again ${before}` : key, one, true];
  }
}

/** Everything that isn't a list or an object, by where it stands. */
function leaves(value: unknown, order: readonly string[], { kind, at }: Place = { kind: "", at: "" }, found = new Map<string, [string, Leaf]>()) {
  if (typeof value !== "object" || value === null) return found.set(at, [kind, (value ?? null) as Leaf]);
  const plain = isBars(value) ? readBars(value) : isTable(value) ? byStock(value, order) : value;
  for (const [key, one, isOne] of entries(plain)) leaves(one, order, { kind: isOne ? kind : `${kind} ${key}`, at: `${at}/${key}` }, found);
  return found;
}

function kindOf(kinds: Kinds, name: string): Kind {
  const known = kinds.get(name) ?? { close: 0, differ: 0, onlyFirst: 0, onlySecond: 0, most: 0, who: new Map<string, Far>() };
  kinds.set(name, known);
  return known;
}

const apart = (a: number, b: number): Far => ({ share: Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)), points: Math.abs(a - b) });

function put(kind: Kind, who: string, { share, points }: Far) {
  const before = kind.who.get(who) ?? { share: 0, points: 0 };
  kind.who.set(who, { share: Math.max(share, before.share), points: Math.max(points, before.points) });
}

function hold(kind: Kind, a: Leaf, b: Leaf, who: string) {
  if (a === b) return;
  if (typeof a === "number" && typeof b === "number") {
    const far = apart(a, b);
    kind.most = Math.max(kind.most, far.share);
    if (far.share <= ROUNDING) return void kind.close++;
    kind.differ++;
    return put(kind, who, far);
  }
  // A dash in one and a number in the other is told apart from two numbers. It comes first and has no points.
  if (a === null) kind.onlySecond++;
  else if (b === null) kind.onlyFirst++;
  else kind.differ++;
  put(kind, who, { share: Infinity, points: 0 });
}

/** Both without the parts that are the same, as going through every price of every stock takes minutes. */
function unlike(a: unknown, b: unknown): [unknown, unknown] {
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) || Array.isArray(b) || isTable(a) || isBars(a)) return [a, b];
  const same = new Set(Object.keys(a).filter((key) => JSON.stringify(a[key as never]) === JSON.stringify(b[key as never])));
  return [a, b].map((one) => Object.fromEntries(Object.entries(one).filter(([key]) => !same.has(key)))) as [unknown, unknown];
}

/** Adds to `kinds` how one file of a night, as "stock/AAPL", compares with the other night's. */
export function compareFile(kinds: Kinds, path: string, [a, b]: readonly [unknown, unknown], order: readonly [readonly string[], readonly string[]]) {
  const [sort, own] = path.split("/") as [string, string | undefined];
  const [left, right] = unlike(a, b), first = leaves(left, order[0]), second = leaves(right, order[1]);
  const who = (at: string) => (sort === "stock" ? own! : at.split("/").find((part) => part !== "columns" && isEntry(part) && !/^\d{4}-/.test(part)) ?? path);
  for (const [at, [kind, value]] of first) hold(kindOf(kinds, sort + kind), value, second.get(at)?.[1] ?? null, who(at));
  for (const [at, [kind, value]] of second) if (!first.has(at)) hold(kindOf(kinds, sort + kind), null, value, who(at));
}

/** The past days as the host's database gets them, by day. */
export function pastFiles(sql: string): Map<string, unknown> {
  const parts = new Map<string, string>();
  for (const [, day, text] of sql.matchAll(/VALUES \('([\d-]+)', \d+, \d+, '([^']*)'\)/g)) parts.set(day!, (parts.get(day!) ?? "") + text!);
  return new Map([...parts].map(([day, text]) => [day, unzipped(Buffer.from(text, "base64"), `past/${day}`)]));
}

/** Node's own error would quote a piece of the text, and with it perhaps a price. */
function unzipped(body: Buffer, path: string): unknown {
  try {
    return JSON.parse(gunzipSync(body).toString());
  } catch {
    throw new Error(`${path} can't be read`);
  }
}

/** The stocks of a kind, those furthest apart first; of ratings with their points where it's more than one. */
function named(who: Kind["who"], areRatings: boolean): string {
  const by = areRatings ? (f: Far) => (f.share === Infinity ? Infinity : f.points) : (f: Far) => f.share;
  const all = [...who].sort(([, a], [, b]) => (by(a) === by(b) ? 0 : by(b) - by(a)));
  return all.slice(0, NAMED).map(([symbol, { points }]) => (areRatings && points > 1 ? `${symbol}(${points})` : symbol)).join(" ") + (all.length > NAMED ? " …" : "");
}

export function report(kinds: Kinds): string[] {
  const all = [...kinds].sort(([, a], [, b]) => b.who.size - a.who.size), sum = (of: (k: Kind) => number) => all.reduce((total, [, k]) => total + of(k), 0);
  const lines = all.filter(([, k]) => k.who.size).map(([name, k]) => {
    const points = Math.max(...[...k.who.values()].map((f) => f.points)), areRatings = points > 0 && RATINGS.has(name.split(" ").at(-1)!);
    const parts = [[k.differ, "differ"], [k.onlyFirst, "only in the first"], [k.onlySecond, "only in the second"], [k.close, "by rounding"]] as const;
    const said = parts.filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(", ");
    return `${name}: ${said}${k.differ ? `, at most ${(100 * k.most).toPrecision(2)}%${areRatings ? ` or ${points} points` : ""}` : ""}; ${k.who.size} of: ${named(k.who, areRatings)}`;
  });
  return [`${sum((k) => k.differ + k.onlyFirst + k.onlySecond)} not the same, in ${lines.length} kinds; ${sum((k) => k.close)} differ by rounding`, ...lines];
}

/** Holds two nights' folders against each other. */
export function compareNights(first: string, second: string): Kinds {
  const kinds: Kinds = new Map(), folders = [join(first, "files"), join(second, "files")] as const;
  const [paths, others] = folders.map((f) => new Set(readdirSync(f, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(f.length + 1)))) as [Set<string>, Set<string>];
  const read = (folder: string, path: string) => unzipped(readFileSync(join(folder, path)), path);
  const order = folders.map((f) => (read(f, "first") as ShortTable).symbols) as [string[], string[]];
  for (const path of new Set([...paths, ...others])) {
    const isHere = paths.has(path), isThere = others.has(path);
    hold(kindOf(kinds, "files"), isHere || null, isThere || null, path);
    if (isHere && isThere) compareFile(kinds, path, [read(folders[0], path), read(folders[1], path)], order);
  }
  const [past, otherPast] = [first, second].map((f) => join(f, "past.sql")).map((f) => (existsSync(f) ? pastFiles(readFileSync(f, "utf8")) : new Map<string, unknown>())) as [Map<string, unknown>, Map<string, unknown>];
  for (const day of new Set([...past.keys(), ...otherPast.keys()])) {
    hold(kindOf(kinds, "past days"), past.has(day) || null, otherPast.has(day) || null, day);
    if (past.has(day) && otherPast.has(day)) compareFile(kinds, `past/${day}`, [past.get(day), otherPast.get(day)], [[], []]);
  }
  return kinds;
}

if (import.meta.main) {
  const [first, second] = process.argv.slice(2);
  if (!first || !second) throw new Error("Name the folders of two nights");
  console.log(report(compareNights(first, second)).join("\n"));
}
