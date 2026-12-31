// Ends in an error if the count that owners.ts wrote shouldn't be published:
//   node scripts/owners-check.ts DIR
// DIR also has companies.sqlite.gz from the daily data, for how many shares each company has.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { companiesIn } from "./owner-companies.ts";
import { gate, overAll } from "./owner-gate.ts";
import type { Packed } from "../src/shared/manifest.ts";
import type { OwnerFile } from "../src/shared/owners.ts";
import { inSingleShares } from "../src/shared/share-units.ts";
import type { Company } from "../src/shared/types.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("Give the folder");
const unpacked = (name: string) => gunzipSync(readFileSync(join(dir, name)));
const db = companiesIn(dir);
if (!db) throw new Error("companies.sqlite.gz isn't there");
const counts = new Map(db.prepare("SELECT symbol, data FROM companies WHERE data IS NOT NULL").all()
  .map((row) => [String(row.symbol), inSingleShares(JSON.parse(String(row.data)) as Company).counts ?? []] as const));
db.close();

const { name } = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Packed, file = JSON.parse(unpacked(name).toString()) as OwnerFile;
const { known, over } = overAll(file, counts), problems = gate(file, counts);
console.log(`${file.quarters[0]!.day}: ${known} widely held stocks have a share count, and of ${over.length} funds would have over 100%:`);
console.log(over.slice(0, 60).map((o) => `${o.symbol} ${Math.round(o.percent)}%`).join(", ") || "none");
if (problems.length) throw new Error(`Not to be published:\n${problems.join("\n")}`);
console.log("Nothing against publishing it.");
