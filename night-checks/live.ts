// What the app's own code makes of Yahoo's answer for some stocks now, as with nothing stored. Prices go to the screen only: don't post them.
//   node --import ./test/own-data.ts night-checks/live.ts RWT,WHLR
import { recentHistory } from "../src/server/yahoo.ts";
await Promise.all((process.argv[2] ?? "").split(",").map(async (symbol) => {
  const all = await recentHistory(symbol).catch((error: Error) => error.message);
  if (typeof all === "string") return console.log(symbol, all);
  const days = all.bars.slice(-4).map((b) => `${b.time.slice(5)} ${b.close} (${b.volume})`).join(", ");
  console.log(symbol, `${all.bars.length} days: ${days}; newest split ${JSON.stringify(all.splits.at(-1) ?? null)}${all.wasCut ? "; came cut short" : ""}`);
}));
