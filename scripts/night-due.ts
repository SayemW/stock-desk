// Whether the night's files still have to be sent (src/shared/night-due.ts). So a night that failed is made up
// for at the build's next start. For GitHub's own steps, as `due=true`.
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/night-due.ts [early|first|first-sent|rehearsal]
// With `early`: whether one has its place that comes before the whole one. With `first` or `first-sent`: whether the round
// minutes after the bell may begin, or be sent.
// With `rehearsal` it's yes at any time, for one that sends nothing.
import { appendFileSync } from "node:fs";
import { nightOnline } from "./look.ts";
import { isDue, isEarlyDue, isFirstDue } from "../src/shared/night-due.ts";

const [stage] = process.argv.slice(2), online = await nightOnline();
const STAGES: Record<string, (now: number) => boolean> = {
  early: (now) => isEarlyDue(online, now), first: (now) => isFirstDue(online, now, "begin"), "first-sent": (now) => isFirstDue(online, now, "send"), rehearsal: () => true,
};
if (stage && !STAGES[stage]) throw new Error("Say of the stage only `early`, `first`, `first-sent` or `rehearsal`");
// A day that is built once more by hand has its night made once more too.
const isForced = !stage && process.env.FORCE === "true", due = isForced || (stage ? STAGES[stage]! : (now: number) => isDue(online, now))(Date.now());
if (stage === "rehearsal") console.log("A rehearsal: nothing is sent.");
else if (stage?.startsWith("first")) console.log(due ? "The first round has its place." : "No first round: one of the session is online, it's too late for one, or the next is of another form.");
else if (stage) console.log(due ? "None of the last session is online yet, or only the first round." : "No early night: one of the last session is online, or the next is of another form.");
else if (isForced) console.log("By hand: the last session's files are made once more.");
else console.log(due ? "The last session's files aren't online yet, or have to be made once more." : "The last session's files are online.");
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${due}\n`);
