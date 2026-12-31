// Yahoo's own answers, which a function of the online version hands on unread (`x-form: yahoo`), put in
// the form that the home server gives at the same addresses.
import { corrected } from "../shared/corrections.ts";
import { EVERY, onGrid, parseEntries, type Intraday, type MinutesAnswer } from "../shared/intraday.ts";
import { withOlder } from "../shared/older.ts";
import { repairSplits } from "../shared/split-repair.ts";
import type { History } from "../shared/types.ts";
import { parseChart, type ChartAnswer } from "../shared/yahoo-chart.ts";
import { fromFiles } from "./files.ts";

/** Sessions by which the two are put on the same shares. More could hold a split that Yahoo's prices lack. */
const SHARED = 20;

/**
 * All of a stock's days. Those that its ready-made file has come from there, as splits that Yahoo lacks
 * and the home server found are in it.
 */
export function readHistory(symbol: string, answer: ChartAnswer, file: History | null, now = Date.now()): History {
  const read = corrected(parseChart(symbol, answer, now)), first = file?.bars[0]?.time;
  let all = read;
  if (file && first !== undefined) {
    const from = read.bars.findIndex((bar) => bar.time >= first), dates = new Set(read.splits.map((split) => split.date));
    const splits = [...read.splits, ...file.splits.filter((split) => !dates.has(split.date))].sort((a, b) => a.date.localeCompare(b.date));
    all = withOlder(file, { ...read, splits, bars: from < 0 ? [] : read.bars.slice(0, from + SHARED) });
  }
  const { bars, splits } = repairSplits(all.bars, all.splits);
  return { ...all, bars, splits, fetchedAt: read.fetchedAt };
}

function readMinutes(symbol: string, answer: MinutesAnswer, query: URLSearchParams): Intraday {
  const every = EVERY.find((n) => String(n) === (query.get("every") ?? "5")) ?? 5, since = Number(query.get("since"));
  return {
    symbol, every, previousClose: answer.chart.result?.[0]?.meta.chartPreviousClose ?? null,
    bars: onGrid(parseEntries(answer), every).filter((bar) => bar.at >= since), fetchedAt: new Date().toISOString(),
  };
}

/** `address` is what was asked for: /api/history/SYMBOL or /api/intraday/SYMBOL. */
export async function readYahoo(address: URL, body: unknown): Promise<History | Intraday> {
  const [, , kind, name = ""] = address.pathname.split("/"), symbol = decodeURIComponent(name);
  if (kind === "intraday") return readMinutes(symbol, body as MinutesAnswer, address.searchParams);
  // Two years of a fund, which no file has.
  if (address.searchParams.has("recent")) return readHistory(symbol, body as ChartAnswer, null);
  const file = await fromFiles<History>(`history/${name}`).catch(() => null);
  return readHistory(symbol, body as ChartAnswer, file?.answer ?? null);
}
