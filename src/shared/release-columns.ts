// Slides kept as pictures have only their text behind them, without tables. There a row of figures is still under the
// headings over it: "3Q'25 2Q'26 3Q'26 YTD'25 YTD'26", or "Three months ended …, Nine months ended …, 2026 2025 2026 2025".
import { daysAfter, daysBetween } from "./periods.ts";
import { fiscalNumber, readHeading } from "./release-periods.ts";

/** A column's period: of a quarter by its number, or of the months up to the quarter's end. */
interface Column { months: number | null; year: number; number: number | null; /** "09-30", which years alone need. */ day: string | null }
interface Asked { end: string; number?: number | null; months?: number }

const PERIOD = /(?:\b[1-4]Q|\bQ[1-4])\s?(?:FY)?['’]?(?:20)?\d\d\b(?:\s(?:YTD|LTM|TTM)\b(?!\s?['’]?\d\d\b))?|\b(?:YTD|LTM|FY)\s?['’]?(?:20)?\d\d\b|(?<![\d,.$])\b20[1-4]\d\b(?![\d,]|\.\d)/;
/** What stands between the columns' names: the change from one to the other. */
const BETWEEN = String.raw`(?:\s|%|\bchange\b|\bvs\.? (?:${PERIOD.source})|\(?\d\)|[$|])*`;
const RUN = new RegExp(`(?:${PERIOD.source})(?:${BETWEEN}(?:${PERIOD.source}))+`, "gi");
const CHANGE = new RegExp(String.raw`\bvs\.? (?:${PERIOD.source})`, "gi");
/** "3Q'26 YTD", or in other releases "YTD 3Q'26": the end of the headings tells which, as no quarter comes after it there. */
const FIRST = /\b(YTD|LTM|TTM)\s((?:[1-4]Q|Q[1-4])\s?(?:FY)?['’]?(?:20)?\d\d\b)/gi;
const inOrder = (run: string) => (/(?:YTD|LTM|TTM)$/i.test(run) ? run : run.replace(FIRST, "$2 $1"));
/** How far over its row a heading may stand, and how far over the years the words that say of how many months they are. */
const ABOVE = 3000, OVER = 220;
const SPANS = /\b(?:three|six|nine|twelve|3|6|9|12)[- ]months? ended\b|\b(?:quarters?|years?) ended\b|\blast twelve months\b|\byear[- ]to[- ]date\b/gi;

function columnOf(name: string): Column {
  const year = Number(/\d\d$/.exec(name.replace(/\s(?:YTD|LTM|TTM)$/i, ""))![0]) + 2000, number = fiscalNumber(name);
  return { months: number === null || /YTD|LTM|TTM/i.test(name) ? null : 3, year, number, day: null };
}

/** Years alone are of the months and the day named over them, "Three months ended September 30,", as many columns for each. */
function spread(columns: readonly Column[], over: string): Column[] | null {
  if (columns.some((c) => c.number !== null)) return [...columns];
  const starts = [...over.matchAll(SPANS)].map((m) => m.index), spans = starts.map((at, i) => readHeading(over.slice(at, starts[i + 1]))), each = columns.length / spans.length;
  return spans.length && Number.isInteger(each) ? columns.map((c, i) => { const span = spans[Math.floor(i / each)]; return { ...c, months: span?.months ?? null, day: span?.day ?? null }; }) : null;
}

/** So many words before the figures are the row's own name. A period in it says what the row is of: "2024 Non-GAAP Diluted EPS". */
const NAME = 8;

/** The columns named last in `before`, the text over a row; null where it isn't sure what they are of. */
export function columnsOver(before: string): Column[] | null {
  const near = before.slice(-ABOVE), last = [...near.matchAll(RUN)].at(-1);
  if (!last || new RegExp(PERIOD.source, "i").test(near.slice(last.index + last[0].length).trim().split(/\s+/).slice(-NAME).join(" "))) return null;
  const names = [...inOrder(last[0].replace(CHANGE, "")).matchAll(new RegExp(PERIOD.source, "gi"))].map(([name]) => columnOf(name));
  return spread(names, near.slice(Math.max(0, last.index - OVER), last.index));
}

const YEAR = 364.5, NEAR = 11;

/** Where the asked quarter and the one of the year before stand in a row of `count` figures under these headings. */
export function placesUnder(before: string, count: number, { end, number, months = 3 }: Asked): { at: number; then: number } | null {
  const columns = months === 3 ? columnsOver(before) : null;
  if (columns?.length !== count) return null;
  // A quarter by its number is of the fiscal year, which is named for the year it ends in.
  const fiscal = number ? Number(daysAfter(end, (4 - number) * 91).slice(0, 4)) : null;
  const endsThen = (c: Column, back: number) => c.day !== null && Math.abs(daysBetween(`${c.year}-${c.day.replace("02-29", "02-28")}`, end) - back * YEAR) <= NEAR;
  const isOf = (c: Column, back: number) => c.months === 3 && (c.number === null ? endsThen(c, back) : c.number === number && fiscal !== null && c.year === fiscal - back);
  const at = (back: number) => columns.flatMap((c, i) => (isOf(c, back) ? [i] : []));
  const now = at(0), then = at(1);
  return now.length === 1 && then.length === 1 ? { at: now[0]!, then: then[0]! } : null;
}
