// The same ready-made files on one's own computer, each made when the page asks for it.
import { bulkSplits } from "./bulk.ts";
import { HttpError } from "./fetch.ts";
import { stocksOf } from "./measures.ts";
import { past, pastDay, pastDays } from "./past.ts";
import { pastFile, stockFileNow } from "./ready-files.ts";
import { makersOf } from "./ready-set.ts";
import { priceStatus, ranks } from "./refresh.ts";
import { listedReports, market } from "./reports.ts";
import { allSymbols } from "./symbols.ts";
import { history } from "./yahoo.ts";
import { INDEXES } from "../shared/market.ts";
import { splitsFile, type SplitsFile } from "../shared/ready-past.ts";

/** The set that the page reads now: another pass over the stocks makes another. */
let held: { name: string; of: Pick<ReturnType<typeof ranks>, "grades" | "prices">; makers: ReturnType<typeof makersOf> } | null = null;
let count = 0;

async function current() {
  const now = ranks(), { updated } = stocksOf(now);
  if (held && held.makers.updated === updated && held.of.grades === now.grades && held.of.prices === now.prices) return held;
  const [status, indexes] = await Promise.all([priceStatus(), Promise.all(INDEXES.map((i) => history(i.symbol)))]);
  const makers = makersOf({ ranks: now, market: market(status), reports: listedReports(), indexes });
  held = { name: `${makers.day}-${process.pid}-${++count}`, of: now, makers };
  return held;
}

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

/** The name of the set there is; 404 until there is a whole one, and the page asks the server for each answer then. */
export async function currentNight(): Promise<string> {
  try {
    return (await current()).name;
  } catch (error) {
    throw new HttpError(404, (error as Error).message);
  }
}

/** What is at /n/NIGHT/PATH, or at /n/past/DAY. */
export async function homeFile(night: string, path: string): Promise<unknown> {
  if (night === "past") return pastOf(path);
  const { name, makers } = await current();
  // A page from before the last pass begins anew with the current set.
  if (night !== name) throw notHere();
  const make = makers.made.get(path);
  if (make) return make();
  if (path === "splits") return splitsAfter((await pastDays()).first);
  const symbol = path.startsWith("stock/") ? path.slice("stock/".length) : null;
  if (symbol === null || !makers.symbols.includes(symbol)) throw notHere();
  return stockFileNow(await history(symbol), await allSymbols(), ranks());
}
