// Writes the night's set of ready-made files from what DATA_DIR holds, for the host to give out:
//   DATA_DIR=... node scripts/ready.ts OUT_DIR
// The files hold prices: they go to the host and nowhere else. Ends with an error unless the set is whole.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { faults, type ReadyFile } from "./goals.ts";
import { priceStatus, rank, ranks } from "../src/server/refresh.ts";
import { readyFiles } from "../src/server/ready-set.ts";
import { market } from "../src/server/reports.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { history } from "../src/server/yahoo.ts";
import { INDEXES } from "../src/shared/market.ts";

const out = process.argv[2];
if (!out) throw new Error("Say where to write the files");
await rank();
const indexes = await Promise.all(INDEXES.map((i) => history(i.symbol)));
rmSync(out, { recursive: true, force: true });
const files: ReadyFile[] = [];
for (const { path, bytes, body } of readyFiles({ symbols: await allSymbols(), ranks: ranks(), market: market(await priceStatus()), indexes })) {
  const at = join(out, path);
  mkdirSync(dirname(at), { recursive: true });
  writeFileSync(at, body);
  files.push({ path, bytes, zipped: body.length });
}
const wrong = faults(files, { first: /^first$/, table: /^table$/, market: /^market$/, stock: /^stock\// });
const sum = files.reduce((total, f) => total + f.zipped, 0);
console.log(`${files.length} files, ${(sum / 1e6).toFixed(1)} MB zipped`);
if (wrong.length) throw new Error(wrong.join("\n"));
process.exit(0);
