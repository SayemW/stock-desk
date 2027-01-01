// Gets the companies of the newest published day, as companies.sqlite.gz, with the `gh` command:
//   node scripts/day-companies.ts FOLDER
import { execFileSync } from "node:child_process";
import { fetchCompanies } from "./data-release.ts";

const [folder] = process.argv.slice(2);
if (!folder) throw new Error("Say where to put them");
fetchCompanies(folder, (...args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
