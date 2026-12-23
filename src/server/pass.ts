// Reading every stock's stored prices once, for all that is worked out from them.
import { allBars } from "./bulk.ts";
import { giveWay } from "./give-way.ts";
import type { Bar } from "../shared/types.ts";

/** Takes each stock in turn, without keeping its bars. What `finish` does is up to each. */
export interface Collector {
  add(symbol: string, bars: Bar[]): void;
}

/** `isOld`: whether a stock's days end too early to be compared with the others, so that only `old` gets it. */
export async function readPrices(symbols: Iterable<string>, collectors: readonly Collector[], { isOld, old }: { isOld?(bars: readonly Bar[]): boolean; old?: Collector } = {}): Promise<void> {
  const pause = giveWay();
  for (const [symbol, bars] of allBars(symbols)) {
    for (const collector of isOld?.(bars) ? [old!] : collectors) collector.add(symbol, bars);
    await pause();
  }
}
