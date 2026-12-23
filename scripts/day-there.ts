// Whether Yahoo has the last session for the indexes that are needed: for some hours of the night it can lack one. Nobody can mend that
// but Yahoo, so the build and the night then end without an error, which would send a mail, and the next start tries
// again. Where Yahoo doesn't answer at all it's an error. For GitHub's own steps, as `there=true`.
//   node scripts/day-there.ts [SYMBOL ...]      those that a night needs without any
import { appendFileSync } from "node:fs";
import { lacking, lateIndexes } from "./daily-facts.ts";
import { history } from "../src/server/yahoo.ts";
import { lastClosedSession } from "../src/shared/calendar.ts";
import { INDEXES } from "../src/shared/market.ts";

const symbols = process.argv.slice(2), session = lastClosedSession(Date.now(), 60);
const wanted = INDEXES.filter((i) => (symbols.length ? symbols.includes(i.symbol) : i.needed));
if (!wanted.length) throw new Error("None of the indexes is called so");
const late = await lateIndexes(session, history, wanted);
// As a notice it also stands on the run's own page.
console.log(late.length ? `::notice::Nothing made: ${lacking(session, late)}. The next start tries again.` : `Yahoo has the prices of ${session} for ${wanted.map((i) => i.name).join(", ")}.`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `there=${!late.length}\n`);
