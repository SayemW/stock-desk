// Takes the newest day's data back, with the `gh` command: the build before it is in use again, or the last one of DAY.
//   node scripts/data-back.ts [DAY]
import { execFileSync } from "node:child_process";
import { putDataBack } from "./data-release.ts";

const day = process.argv[2] || null;
if (day && !/^\d{4}-\d\d-\d\d$/.test(day)) throw new Error("The day has to look like 2026-12-23");
const { day: now } = putDataBack(day, (...args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
console.log(`The data of ${now} is in use again. The day that was taken back isn't built anew unless "Daily data" is started with "force".`);
