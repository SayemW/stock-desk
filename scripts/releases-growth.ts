// A trial: adjusted earnings per share of the last four quarters and the last year, each beside the same
// three years earlier, from the results releases of some companies.
//   DATA_DIR=<empty folder> SEC_CONTACT=<address> node scripts/releases-growth.ts SYMBOLS.txt growth.csv
// The log is public: it gives counts, and never an error's own text.
import { writeFileSync } from "node:fs";
import { adjustedGrowth, type Growth } from "../src/server/release-growth.ts";
import { GROWTH_COLUMNS, perShare } from "./releases-check.ts";
import { given, readEach } from "./releases-trial.ts";

/** `how` in the characters the table allows. */
const plain = (text: string) => text.normalize("NFKD").replace(/[^\w ()/:;+-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 400).trim();

export function growthLine(symbol: string, { quarters, year, filings, how }: Growth): string {
  const both = ({ end, now, then }: Growth["year"]) => [end ?? "", perShare(now), perShare(then)];
  return [symbol, ...both(quarters), ...both(year), filings.join(" "), plain(how)].join(",");
}

if (import.meta.main) {
  const { symbols, out } = given(), none = { end: null, now: null, then: null };
  const lines = await readEach(symbols, async (s) => growthLine(s, await adjustedGrowth(s)), (s, how) => growthLine(s, { quarters: none, year: none, filings: [], how }));
  writeFileSync(out, [GROWTH_COLUMNS.map(([name]) => name).join(","), ...lines].join("\n") + "\n");
}
