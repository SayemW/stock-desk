// The personal tables by themselves, beside a running app or without it.
//   node scripts/own.ts save FILE      copies them into a new file: people, lists and what they keep
//   node scripts/own.ts restore FILE   puts such a copy in place of what is there; everyone signs in again.
//                                      What was there goes to a new file beside it, to be put back the same way
//   node scripts/own.ts adopt FILE     gives the lists saved at home to the only account
// While a running app calculates, it may go on with the old state, and refuse changes, for a few seconds.
// These files are personal: they hold names and Google's ids.
import { existsSync } from "node:fs";
import { db } from "../src/server/db.ts";
import { adoptLists, restoreOwn, saveOwn } from "../src/server/own-copy.ts";

const [what = "", file = "", ...more] = process.argv.slice(2);
if (!["save", "restore", "adopt"].includes(what) || !file || more.length) throw new Error("Use: node scripts/own.ts save|restore|adopt FILE");
// SQLite would make an empty one.
if (what !== "save" && !existsSync(file)) throw new Error("There is no such file");
// A running app may be writing.
db.exec("PRAGMA busy_timeout = 10000");
const before = `${file}.before-${new Date().toISOString().replace(/\W/g, "-")}`;

function work(): Record<string, number> {
  if (what === "save") return saveOwn(db, file);
  return what === "adopt" ? adoptLists(db, file) : restoreOwn(db, file, before);
}
console.log(`${what}:`, Object.entries(work()).map(([name, n]) => `${n} ${name}`).join(", "));
if (what === "restore") console.log(`What was there before is in ${before}`);
