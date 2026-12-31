// A history as the evening before would have left it, out of an evening that fetched every stock whole: so the lean way can be
// tried and held against that same download, on a day when there is no history yet.
//   node scripts/history-cut.ts FROM_FOLDER TO_FOLDER
// FROM_FOLDER may also have a history instead: then it loses its last day, for a rehearsal of the first round.
// Where TO_FOLDER has a history, it does nothing. It holds prices, and goes nowhere.
import type { Evening, Kept } from "./history-form.ts";
import { loadEvening, loadKept, saveKept } from "./history-file.ts";
import { sessionBefore } from "../src/shared/calendar.ts";
import type { RawStock } from "../src/shared/kept.ts";
import type { Found } from "../src/server/found-splits.ts";
import { wholeShares } from "../src/shared/volume.ts";

const round = (x: number) => Math.round(x * 10_000) / 10_000;

/** A stock as it was before `session`: without that day, and where it split then, on its old shares and without the split. */
function before(stock: RawStock, session: string): RawStock {
  const by = stock.splits.filter((s) => s.date >= session).reduce((product, s) => product * s.ratio, 1), price = (x: number) => (by === 1 ? x : round(x * by));
  return {
    ...stock, whole: sessionBefore(session),
    bars: stock.bars.filter((b) => b.time < session).map((b) => ({
      time: b.time, open: b.open && price(b.open), high: price(b.high), low: price(b.low), close: price(b.close), volume: by === 1 ? b.volume : wholeShares(b.volume / by),
    })),
    splits: stock.splits.filter((s) => s.date < session), dividends: stock.dividends.filter((d) => d.date < session),
  };
}

export function cut({ made, day, whole, beside }: Pick<Evening, "made" | "day" | "whole" | "beside">): Kept {
  const found = beside.found as Partial<Found> | undefined, isOld = (x: { date: string }) => x.date < day;
  return {
    made, day: sessionBefore(day),
    // One that first traded that day wasn't there.
    stocks: new Map([...whole].map(([symbol, stock]) => [symbol, before(stock, day)] as const).filter(([, { bars }]) => bars.length)),
    beside: { ...beside, found: { splits: found?.splits?.filter(isOld) ?? [], open: found?.open?.filter(isOld) ?? [] } },
  };
}

if (import.meta.main) {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) throw new Error("Say which folder has the evening, and which one gets the history");
  if (loadKept(to)) console.log("There is a history: nothing to cut");
  else {
    const had = loadKept(from), evening = loadEvening(from) ?? (had && { ...had, whole: had.stocks });
    if (!evening) throw new Error("There is no evening to cut");
    const kept = cut(evening);
    saveKept(to, kept);
    console.log(`Cut to ${kept.day}: ${kept.stocks.size} of ${evening.whole.size} stocks`);
  }
}
