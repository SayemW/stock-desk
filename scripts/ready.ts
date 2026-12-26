// Writes the night's set of ready-made files from what DATA_DIR holds, for the host to give out:
//   DATA_DIR=... node scripts/ready.ts OUT_DIR
// The files hold prices: they go to the host and nowhere else. Ends with an error unless the set is whole.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { faults, type ReadyFile } from "./goals.ts";
import { stocksOf } from "../src/server/measures.ts";
import { pastDays } from "../src/server/past.ts";
import { priceStatus, rank, ranks } from "../src/server/refresh.ts";
import { lookAt } from "../src/server/ready-look.ts";
import { readyFiles } from "../src/server/ready-set.ts";
import { ONLINE } from "../src/server/ready-times.ts";
import { listedReports, market } from "../src/server/reports.ts";
import { allEtfs, allSymbols } from "../src/server/symbols.ts";
import { history } from "../src/server/yahoo.ts";
import { INDEXES } from "../src/shared/market.ts";

/** Never emptied here: by mistake it may be a folder of something else. */
export function mustBeNew(folder: string) {
  if (existsSync(folder) && readdirSync(folder).length) throw new Error("That folder isn't empty. Name a new one");
}

/** Files this many times their goal are a mistake. Less only makes the page a little slower, which is no reason to go without a night. */
const FAR_OVER = 2;
const PARTS = { first: /^first$/, table: /^table$/, market: /^market$/, stock: /^stock\// };

/** Why the set can't be used, and which files are larger than they should be. */
export function judge(files: readonly ReadyFile[]): { wrong: string[]; large: string[] } {
  const wrong = faults(files, PARTS, FAR_OVER);
  return { wrong, large: wrong.length ? [] : faults(files, PARTS) };
}

/** By the last ranking. True where many of the day's volumes are still to come. */
export async function writeSet(out: string): Promise<boolean> {
  mustBeNew(out);
  const indexes = await Promise.all(INDEXES.map((i) => history(i.symbol)));
  const files: ReadyFile[] = [], look = lookAt(stocksOf(ranks()).asOf ?? "");
  // Without them only the search lacks something, which is no reason to go without a night.
  const etfs = await allEtfs().catch((error: Error) => { console.warn("::warning::The night has no ETFs:", error.message); return []; });
  const night = { etfs, symbols: await allSymbols(), ranks: ranks(), market: { ...market(await priceStatus()), times: ONLINE }, reports: listedReports(), firstDay: (await pastDays()).first, indexes };
  for (const { path, bytes, body } of readyFiles(night, look.see)) {
    const at = join(out, path);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, body);
    files.push({ path, bytes, zipped: body.length });
  }
  const { wrong, large } = judge(files);
  const sum = files.reduce((total, f) => total + f.zipped, 0);
  console.log(`${files.length} files, ${(sum / 1e6).toFixed(1)} MB zipped`);
  // Of these only names and sizes, as a night's log is public.
  if (large.length) console.warn([`${large.length} of ${files.length} files are larger than their goal, and sent all the same:`, ...large.slice(0, 20)].join("\n"));
  for (const line of look.lines()) console.log(line);
  // The night is sent all the same: old prices would be worse. At GitHub the line stands at the top of the run.
  if (look.isWrong()) console.log("::warning::Stocks are rated by adjusted earnings that their own pages lack");
  if (wrong.length) throw new Error(wrong.join("\n"));
  return look.isLate();
}

if (import.meta.main) {
  const out = process.argv[2];
  if (!out) throw new Error("Say where to write the files");
  mustBeNew(out);
  await rank();
  await writeSet(out);
  process.exit(0);
}
