// The same ready-made files on one's own computer, each made when the page asks for it.
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { bulkSplits } from "./bulk.ts";
import { HttpError } from "./fetch.ts";
import { stocksOf, type Ranks } from "./measures.ts";
import { namesakes } from "./owners.ts";
import { past, pastDay, pastDays } from "./past.ts";
import { pastFile, oneStockFile } from "./ready-files.ts";
import { makersOf } from "./ready-set.ts";
import { priceStatus, ranks } from "./refresh.ts";
import { homeTimes } from "./ready-times.ts";
import { listedReports, market } from "./reports.ts";
import { allEtfs, allSymbols } from "./symbols.ts";
import { history } from "./yahoo.ts";
import { lastClosedSession, newYork, sessionBefore } from "../shared/calendar.ts";
import { phaseAt } from "../shared/live.ts";
import { INDEXES } from "../shared/market.ts";
import { splitsFile, type SplitsFile } from "../shared/ready-past.ts";
import { etfsFile, HOME, nameOfNight } from "../shared/ready.ts";
import { joinFiles, MOST_AT_ONCE, readSeveral } from "../shared/several.ts";
import type { SymbolInfo } from "../shared/types.ts";

/** The set that the page reads now: another pass over the stocks makes another. */
interface Held {
  name: string;
  ranks: Ranks;
  makers: ReturnType<typeof makersOf>;
  infos: ReadonlyMap<string, SymbolInfo>;
  alike: ReturnType<typeof namesakes>;
}
let held: Held | null = null;
let lastName = "";

/** Never given twice, also not after a new start: a browser keeps the files of a set for good. */
function newName(day: string): string {
  const at = new Date().toISOString().replaceAll(":", "").replace(".", ""), name = HOME + nameOfNight(day, at);
  lastName = name === lastName ? `${name}-2` : name;
  return lastName;
}

async function current() {
  const now = ranks(), { updated } = stocksOf(now);
  if (held && held.makers.updated === updated && held.ranks.grades === now.grades && held.ranks.prices === now.prices) return held;
  // During the first download the page asks every few seconds, and the rest would be worked out for nothing.
  const status = await priceStatus();
  if (!status.complete) throw new Error("The prices aren't all there");
  const [all, indexes] = await Promise.all([allSymbols(), Promise.all(INDEXES.map((i) => history(i.symbol)))]);
  const makers = makersOf({ ranks: now, market: { ...market(status), times: homeTimes() }, reports: listedReports(), indexes });
  held = { name: newName(makers.day), ranks: now, makers, infos: new Map(all.map((s) => [s.symbol, s])), alike: namesakes(all) };
  return held;
}

/** Not all at once, so that the open stock is answered in between. */
const zipped = promisify(gzip) as (text: string) => Promise<Buffer>;
const notHere = () => new HttpError(404, "Not found");

async function splitsAfter(day: string): Promise<SplitsFile> {
  return splitsFile((await allSymbols()).map(({ symbol }) => ({ symbol, splits: bulkSplits(symbol) })), day);
}

async function pastOf(asked: string) {
  const { day } = await pastDay(asked);
  if (day !== asked) throw notHere();
  const { ranks: then, measured, reports } = await past(day);
  return pastFile(stocksOf(then, measured), listedReports(reports), await splitsAfter(day));
}

/** Whether no session is missing after a set of `day`: during a trading day and its evening, the live price brings that day alone. */
export function reaches(day: string, now: number): boolean {
  return day >= (phaseAt(now) === "closed" ? lastClosedSession(now) : sessionBefore(newYork(now).day));
}

/** The name of the set there is; null until there is a whole one that's new enough, and the page asks the server for each answer then. */
export const currentNight = (): Promise<string | null> =>
  current().then(({ name, makers }) => (reaches(makers.day, Date.now()) ? name : null), () => null);

/** The files of several stocks in one, as the host gives them out. */
async function severalOf(set: Held, list: string): Promise<Uint8Array> {
  const symbols = readSeveral(list);
  if (!symbols) throw new HttpError(400, `Choose up to ${MOST_AT_ONCE} stocks`);
  const files: Parameters<typeof joinFiles>[0][number][] = [];
  for (const symbol of symbols) {
    const info = set.infos.get(symbol), file = info && oneStockFile(info, set.makers.stocks, set);
    files.push({ symbol, file: file ? await zipped(JSON.stringify(file)) : null });
  }
  return joinFiles(files);
}

/** What is at /n/NIGHT/PATH, or at /n/past/DAY. */
export async function homeFile(night: string, path: string): Promise<unknown> {
  if (night === "past") return pastOf(path);
  const set = await current(), { name, makers } = set;
  // A page from before the last pass begins anew with the current set.
  if (night !== name) throw notHere();
  const make = makers.made.get(path);
  if (make) return make();
  if (path === "etfs") return etfsFile(await allEtfs());
  if (path === "splits") return splitsAfter((await pastDays()).first);
  if (path.startsWith("stocks/")) return severalOf(set, path.slice("stocks/".length));
  const info = path.startsWith("stock/") ? set.infos.get(path.slice("stock/".length)) : undefined;
  // From the same data as the rest: the page keeps it as long as the set, and asks for prices of this moment by themselves.
  const file = info && oneStockFile(info, makers.stocks, set);
  if (!file) throw notHere();
  return file;
}
