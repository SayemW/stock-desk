// What a look at the finished files of all stocks says for the night's log: whether each stock's page goes by the same
// earnings as the table and the ratings, and how many stocks lack the day's volume. No price is in it.
import { readBars } from "../shared/files.ts";
import { officialKey } from "../shared/measure-types.ts";
import type { StockFile } from "../shared/ready.ts";
import { hasAdjusted } from "../shared/shown-eps.ts";
import { hasVolume } from "../shared/volume.ts";

const NAMED = 20;
/** With more than this part of the day's volumes still to come from Yahoo, the night is made once more in the morning. */
const LATE = 0.01;
const named = (symbols: readonly string[]) => (symbols.length ? ` (${symbols.slice(0, NAMED).join(", ")}${symbols.length > NAMED ? ", …" : ""})` : "");

/** The measures that come from a company's own earnings alone. */
const OWN = ["epsChange0", "epsChange1", "epsChange2", "epsChange3", "yearEpsChange", "epsGrowth", "priceEarnings"].map(officialKey);

/** `see` is given each stock's file, and `lines` says what was seen; with `isWrong` where a stock's page would contradict the table, and with `isLate` where many volumes aren't settled yet. */
export function lookAt(day: string) {
  const adjusted: string[] = [], without: string[] = [], noVolume: string[] = [];
  let traded = 0;
  return {
    see({ symbol, company, measured, bars }: StockFile) {
      const last = readBars(bars).at(-1);
      if (last?.time === day) {
        traded++;
        if (!hasVolume(last)) noVolume.push(symbol);
      }
      if (OWN.some((key) => key in measured.values)) (company && hasAdjusted(company) ? adjusted : without).push(symbol);
    },
    lines: () => [
      `Shown by adjusted earnings in the table: ${adjusted.length + without.length} stocks; without them in their own file: ${without.length}${named(without)}`,
      `Without the volume of ${day}: ${noVolume.length} of ${traded} stocks${named(noVolume)}`,
    ],
    isWrong: () => without.length > 0,
    isLate: () => noVolume.length > LATE * traded,
  };
}
