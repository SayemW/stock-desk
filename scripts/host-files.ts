// Puts together what the host gives out: the page as built, and one night's ready-made files.
//   node scripts/host-files.ts NIGHT_DIR NAME      after `npm run build` and `scripts/ready.ts NIGHT_DIR`
// Only this night's set: a page that is open from before begins anew with it when it misses a file.
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { PAGE_RULES, STREAM_PAGE, STREAM_RULES } from "../src/shared/page-rules.ts";
import { BUILD, isCopied } from "./page.ts";

/** Ours alone, so they may be emptied. */
export const FILES = "host/files", NIGHT_FILES = "host/night/files";

/** What of `dist` goes to the host: not the maps, which hold the whole source and only make the upload longer. */
export const isServed = (file: string) => /^(main|sign-in|push|stream|part-[A-Z0-9]+)\.js$/.test(file) || file === "page.css" || file === BUILD || isCopied(file);

/** For the files that the host gives out without the functions, which send the same by themselves. "!" takes back what an earlier rule has set. */
export const HEADERS = `/*
  Content-Security-Policy: ${PAGE_RULES}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: same-origin
  Strict-Transport-Security: max-age=15552000
${STREAM_PAGE}
  ! Content-Security-Policy
  ! X-Frame-Options
  Content-Security-Policy: ${STREAM_RULES}
/part-*
  Cache-Control: public, max-age=31536000, immutable
`;

const count = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;

/** The page as built, for the Worker with the code. */
export function putPage(): number {
  rmSync(FILES, { recursive: true, force: true });
  mkdirSync(FILES, { recursive: true });
  for (const file of readdirSync("dist").filter(isServed)) cpSync(`dist/${file}`, `${FILES}/${file}`);
  writeFileSync(`${FILES}/_headers`, HEADERS);
  return count(FILES);
}

/** Its day, its form, the moment it was made, and of which round it is. */
export const NIGHT_NAME = /^\d{4}-\d\d-\d\d-[\w-]{1,40}$/;

/** One night's files, for the Worker that has nothing else and no address. */
export function putNight(night: string, name: string): number {
  if (!NIGHT_NAME.test(name)) throw new Error("A night's name is its day and the moment it was made, as in 2026-12-24-f1-2026-12-26T095934123Z");
  rmSync(NIGHT_FILES, { recursive: true, force: true });
  mkdirSync(`${NIGHT_FILES}/n`, { recursive: true });
  cpSync(night, `${NIGHT_FILES}/n/${name}`, { recursive: true });
  writeFileSync(`${NIGHT_FILES}/n/current`, name);
  return count(NIGHT_FILES);
}

if (import.meta.main) {
  const [night, name] = process.argv.slice(2);
  if (!night || !name) throw new Error("Say where the night's files are, and what the night is called");
  console.log(`${putPage()} files in ${FILES}, ${putNight(night, name)} in ${NIGHT_FILES}`);
}
