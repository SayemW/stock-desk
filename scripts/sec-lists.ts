// Which companies have filed something, by SEC's own lists: the index of each day, and its feed of the latest filings
// for the time since. The index is made during the night, so in the evening the day itself is only in the feed.
import { cached } from "../src/server/db.ts";

export interface Filing { cik: number; form: string; /** The day, YYYY-MM-DD. */ filed: string }

/** What a company's figures go by: its reports, its announcements, and that it has taken another's place. From abroad a 6-K can be any of these. */
const REPORTS: ReadonlySet<string> = new Set(["10-Q", "10-K", "20-F", "40-F"]);
const WANTED: ReadonlySet<string> = new Set([...REPORTS, "8-K", "8-K12B", "8-K12G3", "6-K"]);
export const isReport = ({ form }: Filing) => REPORTS.has(form);

/** The feed gives those whose form begins so: 8-K12B comes with 8-K. */
const FEEDS = ["8-K", "10-Q", "10-K", "20-F", "40-F", "6-K"];
const PAGE = 100;
/** On the busiest days some 800 of one form are filed. */
const PAGES = 30;
/** Even between the years more are filed on a day. */
const FEWEST = 200;
/** A feed made longer ago than this, in ms, lacks what came since. */
const STALE = 2 * 3_600_000;
const KEPT = 40 * 86_400_000;

/** A list that can't be gone by. Its message is made here, so that it may stand in a public log. */
export class Unusable extends Error {}

export type Get = (url: string) => Promise<string>;

/** The filings that matter here of one day's index. */
export function inIndex(text: string, day: string): Filing[] {
  const lines = text.split("\n"), head = lines.findIndex((l) => l.startsWith("CIK|"));
  const rows = head < 0 ? [] : lines.slice(head + 2).filter((l) => l.trim());
  if (rows.length < FEWEST) throw new Unusable(`the index of ${day} has only ${rows.length} filings`);
  return rows.flatMap((line) => {
    // A name can hold anything, so the rest is counted from the end.
    const parts = line.split("|"), cik = Number(parts[0]), form = parts.at(-3) ?? "", filed = parts.at(-2) ?? "";
    if (parts.length < 5 || !(cik > 0) || !/^\d{8}$/.test(filed)) throw new Unusable(`the index of ${day} has a line of another form`);
    return WANTED.has(form) ? [{ cik, form, filed: `${filed.slice(0, 4)}-${filed.slice(4, 6)}-${filed.slice(6)}` }] : [];
  });
}

/** Every filing on a page of the feed, newest first, also those that don't matter here. */
export function inFeed(text: string, now: number): Filing[] {
  const [head, ...entries] = text.split("<entry>"), made = Date.parse(/<updated>([^<]+)</.exec(head!)?.[1] ?? "");
  if (!(Math.abs(now - made) < STALE)) throw new Unusable("the feed isn't of this hour");
  return entries.map((entry) => {
    const cik = Number(/\((\d{10})\) \([^()]*\)\s*<\/title>/.exec(entry)?.[1]);
    const form = /<category[^>]* term="([^"]+)"/.exec(entry)?.[1], filed = /Filed:&lt;\/b&gt; (\d{4}-\d\d-\d\d)/.exec(entry)?.[1];
    if (!cik || !form || !filed) throw new Unusable("the feed has an entry of another form");
    return { cik, form, filed };
  });
}

/** SEC's own days off, by month and weekday: a third Monday, a fourth Thursday. The others are on a date. */
const DATES = ["01-01", "06-19", "07-04", "11-11", "12-25"];
const isNth = (day: string, month: string, from: number) => day.slice(5, 7) === month && Number(day.slice(8)) >= from && Number(day.slice(8)) < from + 7;
const shift = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/** Whether SEC works on a day. Those the president gives off once aren't known here. */
export function isWorkday(day: string): boolean {
  const weekday = new Date(day).getUTCDay(), isDate = (d: string) => DATES.includes(d.slice(5));
  if (weekday === 0 || weekday === 6 || isDate(day)) return false;
  // One on a Saturday is kept on the Friday, one on a Sunday on the Monday.
  if ((weekday === 5 && isDate(shift(day, 1))) || (weekday === 1 && isDate(shift(day, -1)))) return false;
  const mondays: [string, number][] = [["01", 15], ["02", 15], ["05", 25], ["09", 1], ["10", 8]];
  return !(weekday === 1 && mondays.some(([month, from]) => isNth(day, month, from))) && !(weekday === 4 && isNth(day, "11", 22));
}

/** The feed goes back to the newest index only. A day without one before that is in neither. */
function noneLacking(from: string, days: readonly string[], matters: (day: string) => boolean): void {
  for (let day = from; day < days.at(-1)!; day = shift(day, 1)) {
    if (isWorkday(day) && matters(day) && !days.includes(day)) throw new Unusable(`there is no index of ${day}`);
  }
}

const DAILY = "https://www.sec.gov/Archives/edgar/daily-index";
const folderOf = (day: string) => `${DAILY}/${day.slice(0, 4)}/QTR${Math.ceil(Number(day.slice(5, 7)) / 3)}`;

/** The days from `from` to `today` that have an index. There is none for a holiday. */
async function indexedDays(from: string, today: string, get: Get): Promise<string[]> {
  const days: string[] = [];
  for (const folder of new Set([folderOf(from), folderOf(today)])) {
    const names = (await get(`${folder}/index.json`)).matchAll(/"master\.(\d{4})(\d\d)(\d\d)\.idx"/g);
    days.push(...[...names].map(([, y, m, d]) => `${y}-${m}-${d}`));
  }
  return [...new Set(days)].filter((d) => d >= from && d <= today).sort();
}

const indexOf = (day: string, get: Get) => cached(`sec:index:2:${day}`, KEPT, async () =>
  inIndex(await get(`${folderOf(day)}/master.${day.replaceAll("-", "")}.idx`), day));

/** What the feed has of one form from after the day `last`, whose index is there. */
async function fedSince(type: string, last: string, known: readonly Filing[], { get, now }: Options): Promise<Filing[]> {
  const all: Filing[] = [];
  for (let page = 0; page < PAGES; page++) {
    const url = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=${type}&owner=include&start=${page * PAGE}&count=${PAGE}&output=atom`;
    const found = inFeed(await get(url), now);
    all.push(...found);
    if (found.some((f) => f.filed <= last)) return all.filter((f) => f.filed > last && WANTED.has(f.form));
    if (found.length < PAGE) break;
  }
  // It has ended without coming to that day. That's right only if there was nothing of the kind on it.
  if (all.length >= PAGE * PAGES || known.some((f) => f.filed === last && f.form.startsWith(type))) {
    throw new Unusable(`the feed of ${type} doesn't go back to ${last}`);
  }
  return all.filter((f) => WANTED.has(f.form));
}

interface Options { get: Get; now: number; /** Whether it matters what was filed on a day. */ matters?: (day: string) => boolean }

/** All that was filed from the day `from` until now. Throws where that can't be said for certain. */
export async function filedSince(from: string, today: string, options: Options): Promise<Filing[]> {
  const days = await indexedDays(from, today, options.get), last = days.at(-1);
  if (!last) throw new Unusable(`there is no index since ${from}`);
  noneLacking(from, days, options.matters ?? (() => true));
  const filings: Filing[] = [];
  for (const day of days) filings.push(...await indexOf(day, options.get));
  const known = [...filings];
  for (const type of FEEDS) filings.push(...await fedSince(type, last, known, options));
  return filings;
}
