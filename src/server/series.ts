// The bars that stocks are measured from, holding once what several of them have in common.
import { KEPT, pack, type Series } from "../shared/measures.ts";
import type { Bar } from "../shared/types.ts";

/** Most stocks have the same days: they get one list, and one text for each day. */
function dayLists() {
  const texts = new Map<string, string>(), lists = new Map<string, string[]>();
  const text = (day: string) => texts.get(day) ?? (texts.set(day, day), day);
  return (bars: readonly Bar[]): string[] => {
    const key = `${bars[0]?.time} ${bars.at(-1)?.time} ${bars.length}`, known = lists.get(key);
    if (known?.every((day, i) => day === bars[i]!.time)) return known;
    const list = bars.map((b) => text(b.time));
    // The first one stays: a stock that missed another day than the rest is the exception.
    if (!known) lists.set(key, list);
    return list;
  };
}

const COLUMNS = ["close", "high", "low", "volume"] as const;

/** Where the bars are the first ones of `whole`, a view of those; else null. */
function beginningOf(whole: Series | undefined, bars: readonly Bar[]): Omit<Series, "time" | "partial"> | null {
  if (!whole || !bars.every((b, i) => b.time === whole.time[i] && COLUMNS.every((key) => b[key] === whole[key][i]))) return null;
  const view = (key: (typeof COLUMNS)[number]) => whole[key].subarray(0, bars.length);
  return { close: view("close"), high: view("high"), low: view("low"), volume: view("volume") };
}

/** Packs the bars of one stock after the other. A past day's are a part of the latest ones, which `latest` gives. */
export function packer(latest: (symbol: string) => Series | undefined = () => undefined) {
  const daysOf = dayLists();
  return (symbol: string, bars: readonly Bar[]): Series => {
    const kept = bars.slice(-KEPT), time = daysOf(kept);
    return { ...(beginningOf(latest(symbol), kept) ?? pack(kept)), time, partial: kept.at(-1)?.partial ?? false };
  };
}
