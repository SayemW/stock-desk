// Whether the night's files still have to be sent (src/shared/night-due.ts). So a night that failed is made up
// for at the build's next start. For GitHub's own steps, as `due=true`.
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/night-due.ts
import { appendFileSync } from "node:fs";
import { nightOnline } from "./look.ts";
import { isDue } from "../src/shared/night-due.ts";

if (import.meta.main) {
  const online = await nightOnline(), due = isDue(online, Date.now());
  console.log(due ? "The last session's files aren't online yet." : "The last session's files are online.");
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${due}\n`);
}
