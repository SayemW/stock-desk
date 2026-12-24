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
  /** The splits after its day that were known when it was made: its prices have them already. */
  splits: SplitsFile;
  /** What its after-tax margin is of. The days made before this was named have the last fiscal year's. */
  marginOf?: "quarter";
}

/** At the host a day is given out in this form, named in the header `x-form`: zipped, and that as text. */
export const PAST_FORM = "gzip-base64";

/** The file out of the answer to /n/past/DAY, which is plain at home. */
export async function pastOf(answer: Response): Promise<PastFile> {
  if (answer.headers.get("x-form") !== PAST_FORM) return answer.json() as Promise<PastFile>;
  const zipped = Uint8Array.from(atob(await answer.text()), (letter) => letter.charCodeAt(0));
  return new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"))).json() as Promise<PastFile>;
}

/** Every split after some day, by symbol. */
export type SplitsFile = Record<string, [date: string, ratio: number][]>;

export const splitsFile = (stocks: Iterable<{ symbol: string; splits: readonly Split[] }>, from: string): SplitsFile =>
  Object.fromEntries([...stocks].flatMap(({ symbol, splits }) => {
    const later = splits.filter((s) => s.date > from).map((s): [string, number] => [s.date, s.ratio]);
    return later.length ? [[symbol, later] as const] : [];
  }));

/** What is counted in shares grows with a split, and the price falls. All else stays. */
const POWER = new Map<string, 1 | -1>([["price", -1], ...MEASURES.filter((m) => m.unit === "shares").map((m) => [m.id, 1] as const)]);

/** What one share of a day has become by the splits after it. */
const sharesSince = (splits: SplitsFile, symbol: string, day: string) =>
  (Object.hasOwn(splits, symbol) ? splits[symbol]! : []).reduce((product, [date, ratio]) => (date > day ? product * ratio : product), 1);

/** `splits` is the current night's list. By what was known then and is known now, one that was learned of late or put right counts too. */
export function readPast({ table, splits: then, marginOf }: PastFile, splits: SplitsFile): Table {
  const read = readTable(table), day = read.asOf;
  // Under the name it has now, the year's would be taken for the quarter's.
  if (marginOf !== "quarter") delete read.columns.netMargin;
  const ratios = read.symbols.map((symbol) => sharesSince(splits, symbol, day) / sharesSince(then, symbol, day));
  if (ratios.every((ratio) => ratio === 1)) return read;
  const columns = Object.entries(read.columns).map(([key, values]) => {
    const power = POWER.get(key);
    return [key, power ? values.map((v, i) => (typeof v === "number" ? v * ratios[i]! ** power : v)) : values] as const;
  });
  return { ...read, columns: Object.fromEntries(columns) };
}
