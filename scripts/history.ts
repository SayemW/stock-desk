// The kept history at the host (see history-store.ts). It says how much there is and never what:
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/history.ts WHAT [WHICH]
// By hand:        create           the database and its tables, where they aren't there
//                 look             reads all of it, as an evening does
//                 back EVENING     takes away EVENING, as "look" writes it, and all after it
// In an evening:  read FOLDER      puts the history there; without one, or if it can't be read, the evening goes the long way
//                 write FOLDER     adds what the evening left there (night.ts)
import { loadEvening, loadKept, saveGiven, saveKept } from "./history-file.ts";
import { atHost, create } from "./history-store.ts";

async function look() {
  const evenings = await atHost.evenings();
  for (const { made, day } of evenings) console.log(`Evening ${made}, up to ${day}`);
  const kept = await atHost.read();
  if (!kept) return void console.log("There is no evening yet");
  const all = [...kept.stocks.values()], days = all.reduce((sum, { bars }) => sum + bars.length, 0);
  console.log(`${all.length} stocks with ${days} days, ${all.filter(({ bars }) => bars.at(-1)?.time === kept.day).length} of them with ${kept.day}. Beside them: ${Object.keys(kept.beside).join(", ") || "nothing"}`);
}

async function read(folder: string) {
  const kept = await atHost.read().catch((error: unknown) => void console.log(`::warning::The kept history can't be used: ${(error as Error).message}`));
  if (!kept) return void console.log("Without a history: every stock is fetched whole");
  saveKept(folder, kept);
  // Without them the evening goes on: a lost day stays as it is.
  const given = await atHost.given().catch((error: unknown) => void console.log(`::warning::No given day can be used: ${(error as Error).message}`)) ?? [];
  saveGiven(folder, given);
  if (given.length) console.log(`Given from outside: ${given.map(({ day, stocks }) => `${day} for ${Object.keys(stocks).length} stocks`).join(", ")}`);
  console.log(`The history of ${kept.day}, with ${kept.stocks.size} stocks`);
}

async function write(folder: string) {
  const evening = loadEvening(folder);
  if (!evening) return void console.log("The evening left nothing to keep");
  await atHost.write(evening, loadKept(folder));
  // It's read once more, as the next evening does: one that can't be is taken away again, and the one before counts.
  await atHost.read().catch(async (error: unknown) => {
    await atHost.takeBack(evening.made).catch((why: unknown) => void console.log(`::warning::Not taken back: ${(why as Error).message}`));
    throw error;
  });
  console.log(`Kept: evening ${evening.made}, up to ${evening.day}, ${evening.whole.size} stocks whole and ${evening.changed.size} with their new day`);
}

const [what, which = ""] = process.argv.slice(2);
if (what === "read" || what === "write") {
  if (!which) throw new Error("Say which folder");
  await (what === "read" ? read : write)(which);
} else {
  if (what === "create") await create();
  else if (what === "back") await atHost.takeBack(which.trim());
  else if (what !== "look") throw new Error("Say what to do: create, look or back; in an evening, read or write");
  await look();
}
