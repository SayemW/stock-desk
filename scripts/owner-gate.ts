// Whether a new count of the funds may take the published one's place, as nobody looks at it before.
import type { OwnerFile, StockOwners } from "../src/shared/owners.ts";
import { countAt } from "../src/shared/owners.ts";
import type { ShareCount } from "../src/shared/types.ts";

/** Held by this many funds a stock says something: with fewer, one fund more or less moves it a lot. */
const WIDELY = 50;
/** From one quarter to the next the stock in the middle moves by a few percent. */
const MOST_MOVED = 1.25;
/** Splits and new shares double some; companies are bought and leave the list. */
const MOST_DOUBLED = 0.05, MOST_GONE = 0.05;
/** Funds can't have more than there is. In a few the count is of another class, or a split came between. */
const MOST_OVER = 0.02;
/** A quarter is about 100 days old when SEC has it, and 200 when it has the next. */
const OLDEST_DAYS = 230;

const total = (stock: StockOwners, quarter: number) => stock.shares[quarter]?.reduce((sum, n) => sum + n, 0) ?? 0;
const share = (part: number, whole: number) => `${part} of ${whole} (${((100 * part) / whole).toFixed(1)}%)`;

/** The stocks of which funds would have more than there is, with the percentage, the most first. */
export function overAll({ quarters, stocks }: OwnerFile, counts: ReadonlyMap<string, readonly ShareCount[]>) {
  const known = Object.entries(stocks).flatMap(([symbol, stock]) => {
    const count = (stock.funds[0] ?? 0) >= WIDELY ? countAt(quarters[0]!.day, counts.get(symbol) ?? []) : null;
    return count ? [{ symbol, percent: (100 * total(stock, 0)) / count }] : [];
  });
  return { known: known.length, over: known.filter((k) => k.percent > 100).sort((a, b) => b.percent - a.percent) };
}

/** From the quarter before to the newest, for what many funds hold. */
function moves({ stocks }: OwnerFile): string[] {
  const before = Object.values(stocks).filter((s) => (s.funds[1] ?? 0) >= WIDELY), both = before.filter((s) => total(s, 0) > 0);
  if (before.length < 1000) return [`Only ${before.length} stocks were held by ${WIDELY} funds the quarter before`];
  const by = both.map((s) => Math.abs(Math.log(total(s, 0) / total(s, 1)))).sort((a, b) => a - b), middle = Math.exp(by[by.length >> 1] ?? Infinity);
  const doubled = by.filter((x) => x > Math.log(2)).length, gone = before.length - both.length;
  return [
    ...(middle > MOST_MOVED ? [`The stock in the middle moved by a factor of ${middle.toFixed(2)}`] : []),
    ...(doubled > both.length * MOST_DOUBLED ? [`Doubled or halved: ${share(doubled, both.length)}`] : []),
    ...(gone > before.length * MOST_GONE ? [`No fund has them any more: ${share(gone, before.length)}`] : []),
  ];
}

/** What is wrong with it, for the log; empty when it can be published. `counts`: how many shares each company has reported. */
export function gate(file: OwnerFile, counts: ReadonlyMap<string, readonly ShareCount[]>): string[] {
  const { known, over } = overAll(file, counts);
  return [
    ...(file.quarters.length > 1 ? moves(file) : []),
    ...(known < 1000 ? [`Only ${known} stocks have a share count to compare with`] : []),
    ...(over.length > known * MOST_OVER ? [`Funds would have more than all shares: ${share(over.length, known)}`] : []),
  ];
}

/** The quarters that SEC lists and nobody has counted. Throws where SEC's own newest is so old that something must have changed there. */
export function uncounted(listed: readonly { day: string }[], counted: readonly string[], now = Date.now()): string[] {
  const newest = listed[0]?.day;
  if (!newest) throw new Error("SEC's page lists no files");
  if (now - Date.parse(newest) > OLDEST_DAYS * 86_400_000) throw new Error(`SEC's newest quarter is ${newest}. Has the page moved?`);
  return listed.map((l) => l.day).filter((day) => !counted.includes(day));
}
