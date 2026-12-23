// The kept history: its form, and how evenings are put together. No network and no database here (see history-store.ts).
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { readBars, shortBars, type ShortBars } from "../src/shared/files.ts";
import { KEPT } from "../src/shared/past-day.ts";
import type { Bar, Split } from "../src/shared/types.ts";

/** A day as Yahoo gives it. `open` is null where it came by the short answer, which lacks it. */
export type RawBar = Omit<Bar, "open" | "partial"> & { open: number | null };
/** What is kept of a stock, without anything that we put right ourselves. */
export interface RawStock {
  bars: RawBar[];
  splits: Split[];
  dividends: { date: string; amount: number }[];
  firstTrade: string | null;
  /** The session up to which it was last fetched whole. Its dividends are known up to then. */
  whole: string;
}

/** What one evening adds. */
export interface Evening {
  /** Its name: when it was made, in UTC, as in 2026-12-23T22:31. */
  made: string;
  /** The session it brings the history up to. */
  day: string;
  /** Stocks that take the place of what there is of them. */
  whole: ReadonlyMap<string, RawStock>;
  /** Of the others, the new day and older days with another value. */
  changed: ReadonlyMap<string, readonly RawBar[]>;
  /** What belongs to this evening and isn't Yahoo's price: splits that we found, share counts. */
  beside: Readonly<Record<string, unknown>>;
  /** All stocks that belong to it. */
  symbols: readonly string[];
}
export interface Kept { made: string; day: string; stocks: Map<string, RawStock>; beside: Record<string, unknown> }

/** A row of the table `pieces`. */
export interface Piece { kind: string; name: string; made: string; part: number; parts: number; text: string }

/** So many evenings can be taken back. */
export const BACK = 7;
/** A statement may have 100 KB. */
const PART = 90_000;
/** Beside the others, and so not free for them: all stocks of the evening, and what the whole is once it's in. */
const SYMBOLS = "symbols", SUM = "sum";

const MADE = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/, DAY = /^\d{4}-\d\d-\d\d$/;
const NAME = /^[\^A-Za-z][A-Za-z0-9.$-]{0,30}$/;
/** What goes into a statement is held against its form first, so that none can end the text early. */
export function safe(text: string, form: "made" | "day" | "name"): string {
  if (!{ made: MADE, day: DAY, name: NAME }[form].test(text)) throw new Error(`Not written as a ${form}`);
  return text;
}

// ---- Writing ----

type ShortStock = Omit<RawStock, "bars"> & { bars: ShortBars; /** The places of the days without an open. */ noOpen: number[] };
const shortStock = ({ bars, ...rest }: RawStock): ShortStock => ({
  ...rest, bars: shortBars(bars.map((b) => ({ ...b, open: b.open ?? b.close }))), noOpen: bars.flatMap((b, i) => (b.open === null ? [i] : [])),
});

type ShortDay = [time: string, open: number | null, high: number, low: number, close: number, volume: number];
const shortDay = (b: RawBar): ShortDay => [b.time, b.open, b.high, b.low, b.close, b.volume];

function piecesOf(made: string, kind: string, name: string, content: unknown): Piece[] {
  // Base64 has no sign that would end the text early.
  const text = gzipSync(JSON.stringify(content), { level: 9 }).toString("base64"), parts = Math.ceil(text.length / PART);
  return Array.from({ length: parts }, (_, part) => ({ kind, name: safe(name, "name"), made, part, parts, text: text.slice(part * PART, (part + 1) * PART) }));
}

/** Whether a stock can have had such a day. What is kept stays, so no other gets in. Prices are kept to 0.0001. */
export const canBe = ({ open, high, low, close, volume }: RawBar): boolean =>
  [open ?? close, high, low, close, volume].every(Number.isFinite) && Math.min(open ?? close, low) >= 0.0001 && low <= close && close <= high && volume >= 0;

function checkDays(bars: readonly RawBar[], upTo: string): void {
  // A day of tomorrow is one still trading.
  if (!bars.every((b, i) => canBe(b) && safe(b.time, "day") <= upTo && (i === 0 || b.time > bars[i - 1]!.time))) throw new Error("A day that can't be kept");
}

function check({ made, day, whole, changed, beside, symbols }: Evening): void {
  safe(made, "made");
  for (const one of [day, ...[...whole.values()].map((s) => s.whole)]) safe(one, "day");
  if (!symbols.length) throw new Error("An evening without stocks");
  if (Object.hasOwn(beside, SYMBOLS) || Object.hasOwn(beside, SUM)) throw new Error("That name is taken");
  const all = new Set(symbols);
  for (const symbol of [...whole.keys(), ...changed.keys()]) if (!all.has(symbol)) throw new Error("A stock that doesn't belong to the evening");
  for (const { bars } of whole.values()) if (!bars.length) throw new Error("A stock without a day");
  for (const bars of [...[...whole.values()].map((s) => s.bars), ...changed.values()]) checkDays(bars, day);
}

/** What the whole is after an evening. A row that is lost later, or put together wrongly, shows by it. */
function sumOf({ day, stocks, beside }: Omit<Kept, "made">) {
  const sum = createHash("sha256").update(JSON.stringify([day, Object.entries(beside).sort(([a], [b]) => (a < b ? -1 : 1))]));
  let days = 0;
  for (const symbol of [...stocks.keys()].sort()) {
    const { bars, splits, dividends, firstTrade, whole } = stocks.get(symbol)!;
    sum.update(JSON.stringify([symbol, splits, dividends, firstTrade, whole, bars.map(shortDay)]));
    days += bars.length;
  }
  return { stocks: stocks.size, days, sum: sum.digest("hex") };
}

/** As it is once it has been written and read. */
const asKept = <T>(content: T) => JSON.parse(JSON.stringify(content)) as T;

/** What the history is after this evening: worked out from what was there before, and not from the tables. */
function after(before: Kept | null, { day, whole, changed, beside, symbols }: Evening) {
  const stocks = new Map(symbols.map((symbol) => {
    const now = whole.get(symbol), had = before?.stocks.get(symbol);
    if (now) return [symbol, longStock(asKept(shortStock(now)))];
    if (!had) throw new Error("A stock that is neither there nor brought");
    return [symbol, { ...had, bars: withDays(had.bars, (changed.get(symbol) ?? []).map(shortDay)) }];
  }));
  return { day, stocks, beside: asKept(beside) };
}

/** Every piece of an evening, onto the history `before` it. */
export function pieces(evening: Evening, before: Kept | null): Piece[] {
  check(evening);
  if (before && (evening.made <= before.made || evening.day < before.day)) throw new Error("There's a later evening already");
  const { made, whole, changed, beside, symbols } = evening, days = Object.fromEntries([...changed].map(([symbol, bars]) => [symbol, bars.map(shortDay)]));
  return [
    ...[...whole].flatMap(([symbol, stock]) => piecesOf(made, "stock", symbol, shortStock(stock))),
    ...piecesOf(made, "changes", "all", days),
    ...Object.entries({ ...beside, [SYMBOLS]: symbols, [SUM]: sumOf(after(before, evening)) }).flatMap(([name, content]) => piecesOf(made, "beside", name, content)),
  ];
}

/** The evening that is the oldest one can go back to; without one yet nothing is cleared away. */
const OLDEST = `(SELECT made FROM evenings ORDER BY made DESC LIMIT 1 OFFSET ${BACK})`;
/** What no evening needs any more that one can go back to. */
const CLEAR = [
  `DELETE FROM pieces WHERE kind <> 'changes' AND made < ${OLDEST} AND EXISTS (SELECT 1 FROM pieces n WHERE n.kind = pieces.kind AND n.name = pieces.name AND n.made > pieces.made AND n.made <= ${OLDEST});`,
  `DELETE FROM pieces WHERE kind = 'changes' AND made <= (SELECT min(last) FROM (SELECT max(made) last FROM pieces WHERE kind = 'stock' AND made <= ${OLDEST} GROUP BY name));`,
  `DELETE FROM evenings WHERE made < ${OLDEST};`,
];

/** All that writes an evening, in one file: its line comes after everything of it, and what isn't needed any more goes last. */
export function eveningSql(evening: Evening, before: Kept | null): string {
  const rows = pieces(evening, before).map((p) => `INSERT INTO pieces VALUES ('${p.kind}', '${p.name}', '${p.made}', ${p.part}, ${p.parts}, '${p.text}');`);
  const listed = JSON.stringify(evening.symbols.map((s) => safe(s, "name")));
  return [
    // Left behind by one that stopped halfway.
    "DELETE FROM pieces WHERE made > coalesce((SELECT max(made) FROM evenings), '');",
    ...rows,
    `INSERT INTO evenings VALUES ('${evening.made}', '${evening.day}');`,
    // Before the others: a stock that is gone would keep every evening's changes for good.
    `DELETE FROM pieces WHERE kind = 'stock' AND made < ${OLDEST} AND name NOT IN (SELECT value FROM json_each('${listed}'));`,
    ...CLEAR, "",
  ].join("\n");
}

/** This evening and all after it, as they build on it. */
export const backSql = (made: string) => ["evenings", "pieces"].map((table) => `DELETE FROM ${table} WHERE made >= '${safe(made, "made")}';`).join(" ");

// ---- Reading ----

interface Content { kind: string; name: string; made: string; read(): unknown }

/** What the rows hold, oldest evening first. A piece that isn't whole throws only once it's read: what a later one has replaced does no harm. */
function contents(rows: readonly Piece[]): Content[] {
  return [...Map.groupBy(rows, (p) => `${p.made} ${p.kind} ${p.name}`).values()].map((all) => {
    const [{ kind, name, made, parts }] = all as [Piece], sorted = all.toSorted((x, y) => x.part - y.part);
    return { kind, name, made, read() {
      if (sorted.length !== parts || sorted.some((p, i) => p.part !== i)) throw new Error("A piece of the history isn't whole");
      try {
        return JSON.parse(gunzipSync(Buffer.from(sorted.map((p) => p.text).join(""), "base64")).toString()) as unknown;
      } catch {
        // The parser's own message quotes the text.
        throw new Error("A piece of the history can't be read");
      }
    } };
  }).sort((x, y) => x.made.localeCompare(y.made));
}

function longStock({ bars, noOpen, ...rest }: ShortStock): RawStock {
  const without = new Set(noOpen);
  return { ...rest, bars: readBars(bars).map((b, i) => (without.has(i) ? { ...b, open: null } : b)) };
}

/** `bars` with these days in their places, and no more days than are kept. */
function withDays(bars: readonly RawBar[], days: readonly ShortDay[]): RawBar[] {
  const all = new Map(bars.map((b) => [b.time, b]));
  for (const [time, open, high, low, close, volume] of days) all.set(time, { time, open, high, low, close, volume });
  return [...all.values()].sort((a, b) => a.time.localeCompare(b.time)).slice(-KEPT);
}

/** Puts the changed days over the stocks: those of the evenings after the one that brought a stock whole. */
function change(stocks: ReadonlyMap<string, { made: string; stock: RawStock }>, made: string, changes: Record<string, ShortDay[]>): void {
  for (const [symbol, days] of Object.entries(changes)) {
    const has = stocks.get(symbol);
    if (has && made > has.made) has.stock.bars = withDays(has.stock.bars, days);
  }
}

/**
 * The history as of its latest evening, from all that is stored; null where there is none yet. Throws where a stock
 * is missing, a piece is broken or the whole isn't what it was when the evening was written: then nothing of it is to be used.
 */
export function together(evenings: readonly { made: string; day: string }[], rows: readonly Piece[]): Kept | null {
  const last = evenings.toSorted((a, b) => a.made.localeCompare(b.made)).at(-1);
  if (!last) return null;
  const stored = contents(rows.filter((p) => p.made <= last.made));
  // An evening brings all of these, so only the last one's count.
  const { [SYMBOLS]: symbols, [SUM]: sum, ...beside } = Object.fromEntries(stored.filter((p) => p.kind === "beside" && p.made === last.made).map((p) => [p.name, p.read()]));
  const listed = (symbols ?? []) as string[], newest = new Map(stored.filter((p) => p.kind === "stock").map((p) => [p.name, p])), missing = listed.filter((s) => !newest.has(s));
  if (!listed.length || missing.length) throw new Error(`The history lacks ${missing.length} of ${listed.length} stocks`);
  const stocks = new Map(listed.map((symbol) => {
    const { made, read } = newest.get(symbol)!;
    return [symbol, { made, stock: longStock(read() as ShortStock) }];
  }));
  const oldest = [...stocks.values()].map((s) => s.made).sort()[0]!;
  for (const { kind, made, read } of stored) if (kind === "changes" && made > oldest) change(stocks, made, read() as Record<string, ShortDay[]>);
  const kept = { ...last, stocks: new Map([...stocks].map(([symbol, { stock }]) => [symbol, stock])), beside };
  if (!isDeepStrictEqual(sum, sumOf(kept))) throw new Error("The history isn't what its latest evening left");
  return kept;
}
