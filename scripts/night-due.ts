// Whether the night's files still have to be sent: yes unless those of the last session are online,
// in the form that this code makes. In the morning also where a price's jump was unexplained. So a night
// that failed is made up for at the build's next start. For GitHub's own steps, as `due=true`.
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/night-due.ts
import { appendFileSync } from "node:fs";
import { nightOnline } from "./look.ts";
import { lastClosedSession, newYork, OPENS } from "../src/shared/calendar.ts";
import { AGAIN, FORM, formOf } from "../src/shared/ready.ts";

/** Minutes after the close, as in night.ts. */
const SETTLED = 60;

/** A night takes about an hour. */
const TAKES = 90;

/** From three in New York, and over before trading begins: Yahoo has had the night to list a split, and still tells the close before. */
export function isMorning(now: number): boolean {
  const { minutes } = newYork(now);
  return minutes >= 3 * 60 && minutes < OPENS - TAKES;
}

export const isDue = (online: string | null, now: number) =>
  !online?.startsWith(`${lastClosedSession(now, SETTLED)}-`) || formOf(online) !== FORM || (online.endsWith(AGAIN) && isMorning(now));

if (import.meta.main) {
  const online = await nightOnline(), due = isDue(online, Date.now());
  console.log(due ? "The last session's files aren't online yet, or have to be made once more." : "The last session's files are online.");
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${due}\n`);
}
