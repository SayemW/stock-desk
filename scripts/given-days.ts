// A day that Yahoo has lost, from a computer that has it from that evening: its form, what is checked, and how it gets into the history.
import { gunzipSync, gzipSync } from "node:zlib";
import { isSession } from "../src/shared/calendar.ts";
import { canBe, type RawBar, type RawStock } from "../src/shared/kept.ts";
import type { Bar, Split } from "../src/shared/types.ts";
import { hasVolume } from "../src/shared/volume.ts";
import { isName, safe } from "./history-form.ts";

/** Of one stock: open, high, low, close, volume, and the close of the day before, to see that both are on the same shares. */
export type GivenStock = [open: number, high: number, low: number, close: number, volume: number, before: number];
export interface GivenDay { day: string; stocks: Record<string, GivenStock> }
/** A row of `given_days`. */
export interface GivenPiece { day: string; part: number; parts: number; given: string; text: string }

/** With fewer it isn't a day of the whole market. */
const LEAST = 5000;
/** A statement may have 100 KB. */
const PART = 90_000;
/** Two closes this near each other are the same. */
const SAME = 1e-3;
/** The last hour lacks the closing auction, so a close put together from the hours may lie so far from the real one. */
const BY_HOURS = 0.02;

export interface Stored { symbol: string; bars: readonly Bar[]; /** Whether we put its prices right ourselves: then they aren't Yahoo's. */ isOurs: boolean; /** Fetched only after the day was final. */ isLate: boolean }

/** The day out of a computer's own store, and why others are left out. */
export function takeOut(day: string, stored: Iterable<Stored>): { given: GivenDay; left: Map<string, number> } {
  if (!isSession(day)) throw new Error("Nothing was traded on that day");
  const given: GivenDay = { day, stocks: {} }, left = new Map<string, number>();
  for (const { symbol, bars, isOurs, isLate } of stored) {
    const at = bars.findIndex((b) => b.time === day), bar = bars[at], before = bars[at - 1];
    const why = !isName(symbol) ? "with a name that the history can't have" : !bar || !before ? "without that day, or the one before" : isOurs ? "put right by us" : wrong(bar, isLate);
    if (why) left.set(why, (left.get(why) ?? 0) + 1);
    else given.stocks[symbol] = [bar!.open, bar!.high, bar!.low, bar!.close, bar!.volume, before!.close];
  }
  return { given, left };
}

function wrong(bar: Bar, isLate: boolean): string | null {
  if (bar.partial || !isLate) return "from before the day was over";
  if (!hasVolume(bar) || !Number.isInteger(bar.volume)) return "without a volume";
  return canBe(bar) && bar.open >= bar.low && bar.open <= bar.high ? null : "with a price that can't be";
}

/** Puts it into the table in place of what there is of the day. `given`: when, in UTC. */
export function givenSql({ day, stocks }: GivenDay, given: string, least = LEAST): string {
  const count = Object.keys(stocks).length;
  if (count < least) throw new Error(`Only ${count} stocks: that isn't the whole market's day`);
  const text = gzipSync(JSON.stringify(stocks), { level: 9 }).toString("base64"), parts = Math.ceil(text.length / PART);
  return [`DELETE FROM given_days WHERE day = '${safe(day, "day")}';`, ...Array.from({ length: parts }, (_, part) =>
    `INSERT INTO given_days VALUES ('${day}', ${part}, ${parts}, '${safe(given, "made")}', '${text.slice(part * PART, (part + 1) * PART)}');`), ""].join("\n");
}

/** Throws where a part is missing or can't be read, and never with a piece of it. */
export function readGiven(rows: readonly GivenPiece[]): GivenDay[] {
  return [...Map.groupBy(rows, (r) => r.day)].map(([day, some]) => {
    const all = some.toSorted((a, b) => a.part - b.part);
    if (all.length !== all[0]!.parts || all.some((r, i) => r.part !== i)) throw new Error(`The given day ${day} isn't whole`);
    try {
      return { day, stocks: JSON.parse(gunzipSync(Buffer.from(all.map((r) => r.text).join(""), "base64")).toString()) as Record<string, GivenStock> };
    } catch {
      throw new Error(`The given day ${day} can't be read`);
    }
  });
}

/** How many of today's shares one can have been when the day was given: 1, or by the splits since, the latest first. One may be in the given day already. */
const since = (splits: readonly Split[], day: string) =>
  splits.filter((s) => s.date > day).sort((a, b) => b.date.localeCompare(a.date)).reduce((all, s) => [...all, all.at(-1)! * s.ratio], [1]);

/** The given day of a stock on the shares it's kept on; null where the history has the day, or where the two don't fit. */
export function fitting({ bars, splits }: RawStock, day: string, [open, high, low, close, volume, before]: GivenStock): RawBar | null {
  const had = bars.find((b) => b.time === day), last = bars.findLast((b) => b.time < day);
  if (!last || !bars.some((b) => b.time > day) || (had && hasVolume(had))) return null;
  const by = since(splits, day).find((ratio) => Math.abs(before / ratio / last.close - 1) <= SAME);
  if (by === undefined || (had && Math.abs(close / by / had.close - 1) > BY_HOURS)) return null;
  return { time: day, open: open / by, high: high / by, low: low / by, close: close / by, volume: Math.round(volume * by) };
}

/** The given days that the history lacks, by stock: missing, or put together from the hours and so without a volume. */
export function lacking(stocks: ReadonlyMap<string, RawStock>, given: readonly GivenDay[]): Map<string, RawBar[]> {
  const found = new Map<string, RawBar[]>();
  if (!given.length) return found;
  for (const [symbol, { ...stock }] of stocks) {
    const days = given.flatMap(({ day, stocks: { [symbol]: one } }) => (one ? fitting(stock, day, one) ?? [] : []));
    if (days.length) found.set(symbol, days);
  }
  return found;
}

/** `stock` with these days in their places. */
export const withGiven = (stock: RawStock, days: readonly RawBar[]): RawStock =>
  ({ ...stock, bars: [...stock.bars.filter((b) => !days.some((d) => d.time === b.time)), ...days].sort((a, b) => a.time.localeCompare(b.time)) });
