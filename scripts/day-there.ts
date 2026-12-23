// Whether Yahoo has the last session for the indexes: for some hours of the night it can lack one. Nobody can mend that
// but Yahoo, so the build and the night then end without an error, which would send a mail, and the next start tries
// again. Where Yahoo doesn't answer at all it's an error. For GitHub's own steps, as `there=true`.
//   node scripts/day-there.ts [SYMBOL ...]      all indexes without any
import { appendFileSync } from "node:fs";
import { lateIndexes } from "./daily-facts.ts";
import { history } from "../src/server/yahoo.ts";
import { lastClosedSession } from "../src/shared/calendar.ts";

const symbols = process.argv.slice(2), session = lastClosedSession(Date.now(), 60);
const late = await lateIndexes(session, history, symbols.length ? symbols : undefined);
// As a notice it also stands on the run's own page.
console.log(late.length ? `::notice::Nothing made: Yahoo has no prices of ${session} for ${late.join(", ")} yet. The next start tries again.` : `Yahoo has the indexes' prices of ${session}.`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `there=${!late.length}\n`);
