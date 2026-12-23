// The kept history at the host, by hand (see history-store.ts). It says how much there is and never what:
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/history.ts create|look|back [EVENING]
// create: the database and its tables, where they aren't there. look: reads all of it, as an evening does.
// back: takes away EVENING, as "look" writes it, and all after it.
import { atHost, create } from "./history-store.ts";

async function look() {
  const evenings = await atHost.evenings();
  for (const { made, day } of evenings) console.log(`Evening ${made}, up to ${day}`);
  const kept = await atHost.read();
  if (!kept) return void console.log("There is no evening yet");
  const all = [...kept.stocks.values()], days = all.reduce((sum, { bars }) => sum + bars.length, 0);
  console.log(`${all.length} stocks with ${days} days, ${all.filter(({ bars }) => bars.at(-1)?.time === kept.day).length} of them with ${kept.day}. Beside them: ${Object.keys(kept.beside).join(", ") || "nothing"}`);
}

const [what, evening = ""] = process.argv.slice(2);
if (what === "create") await create();
else if (what === "back") await atHost.takeBack(evening.trim());
else if (what !== "look") throw new Error("Say what to do: create, look or back");
await look();
