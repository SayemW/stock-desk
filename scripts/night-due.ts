// Whether the night's files still have to be sent (src/shared/night-due.ts). So a night that failed is made up
// for at the build's next start. For GitHub's own steps, as `due=true`.
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/night-due.ts [early]
// With SENT, a file, it leaves there when the last nights went online (night-times.ts).
// With `early`: whether one has its place that comes before the whole one.
import { appendFileSync, writeFileSync } from "node:fs";
import { nightOnline, nightsSent } from "./look.ts";
import { isDue, isEarlyDue } from "../src/shared/night-due.ts";

const [stage] = process.argv.slice(2), online = await nightOnline();
if (stage && stage !== "early") throw new Error("Say of the stage only `early`");
// A day that is built once more by hand has its night made once more too.
const isForced = !stage && process.env.FORCE === "true", due = isForced || (stage ? isEarlyDue : isDue)(online, Date.now());
if (stage) console.log(due ? "None of the last session is online yet." : "No early night: one of the last session is online, or the next is of another form.");
else if (isForced) console.log("By hand: the last session's files are made once more.");
else console.log(due ? "The last session's files aren't online yet, or have to be made once more." : "The last session's files are online.");
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${due}\n`);
// The night is made all the same without them.
if (due && process.env.SENT) await nightsSent().then((all) => writeFileSync(process.env.SENT!, JSON.stringify(all)), () => console.log("::warning::When the last nights went online isn't known"));
