// The kept history at the host (see history-store.ts). It says how much there is and never what:
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/history.ts WHAT [WHICH]
// By hand:        create           the database and its tables, where they aren't there
//                 look             reads all of it, as an evening does
//                 moved [DAY]      how far the volumes of DAY, or of the latest, moved from each of its evenings to the last one
//                 back EVENING     takes away EVENING, as "look" writes it, and all after it
// In an evening:  read FOLDER      puts the history there; `there=true` for GitHub's steps. Without one, or if it can't be read, the evening goes the long way
//                 after FOLDER NEW  waits until there is one of a later day than that in FOLDER, and puts it into NEW
//                 write FOLDER     adds what the evening left there (night.ts)
import { appendFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { loadEvening, loadKept, saveKept } from "./history-file.ts";
import { moved } from "./history-moved.ts";
import { atHost, create } from "./history-store.ts";

async function look() {
  const evenings = await atHost.evenings();
  for (const { made, day } of evenings) console.log(`Evening ${made}, up to ${day}`);
  const kept = await atHost.read();
  if (!kept) return void console.log("There is no evening yet");
  const all = [...kept.stocks.values()], days = all.reduce((sum, { bars }) => sum + bars.length, 0);
  console.log(`${all.length} stocks with ${days} days, ${all.filter(({ bars }) => bars.at(-1)?.time === kept.day).length} of them with ${kept.day}. Beside them: ${Object.keys(kept.beside).join(", ") || "nothing"}`);
}

async function tellMoved(day: string) {
  const all = await atHost.days(day), last = all.at(-1);
  if (!last) return void console.log("There is no evening of that day");
  console.log(`${last.day}, against its last evening, ${last.made}`);
  for (const { made, bars } of all.slice(0, -1)) for (const line of [`Evening ${made}`, ...moved(bars, last.bars).map((text) => `  ${text}`)]) console.log(line);
}

async function read(folder: string) {
  const kept = await atHost.read().catch((error: unknown) => void console.log(`::warning::The kept history can't be used: ${(error as Error).message}`));
  if (!kept) return void console.log("Without a history: every stock is fetched whole");
  saveKept(folder, kept);
  console.log(`The history of ${kept.day}, with ${kept.stocks.size} stocks`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "there=true\n");
}

/** Five hours, as the evening it waits for may only come with the whole night. */
const LOOKS = 60, BETWEEN = 5 * 60_000;

async function after(folder: string, into: string) {
  const had = loadKept(folder)?.day ?? "";
  for (let i = 0; i < LOOKS; i++) {
    // One look may fail, as while an evening is being written.
    const last = (await atHost.evenings().catch(() => [])).at(-1);
    if (last && last.day > had) return read(into);
    await setTimeout(BETWEEN);
  }
  console.log(`::warning::No evening after ${had} came`);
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
  console.log(`Kept: evening ${evening.made}, up to ${evening.day}, ${evening.whole.size} stocks whole and ${[...evening.changed.values()].filter((days) => days.length).length} with a new or mended day`);
}

const [what, which = "", into = ""] = process.argv.slice(2);
if (what === "after") {
  if (!which || !into) throw new Error("Say which folder, and where to put the new one");
  await after(which, into);
} else if (what === "read" || what === "write") {
  if (!which) throw new Error("Say which folder");
  await (what === "read" ? read : write)(which);
} else if (what === "moved") {
  await tellMoved(which.trim());
} else {
  if (what === "create") await create();
  else if (what === "back") await atHost.takeBack(which.trim());
  else if (what !== "look") throw new Error("Say what to do: create, look, moved or back; in an evening, read or write");
  await look();
}
