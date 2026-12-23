// Puts together what the host gives out: the page as built, and one night's ready-made files.
//   node scripts/host-files.ts NIGHT_DIR NAME      after `npm run build` and `scripts/ready.ts NIGHT_DIR`
// Only this night's set: a page that is open from before begins anew with it when it misses a file.
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { BUILD, isCopied } from "./page.ts";

/** Ours alone, so it may be emptied. */
export const FILES = "host/files";

/** What of `dist` goes to the host: not the maps, which hold the whole source and only make the upload longer. */
export const isServed = (file: string) => /^(main|sign-in|push|part-[A-Z0-9]+)\.js$/.test(file) || file === "page.css" || file === BUILD || isCopied(file);

/** For the files that the host gives out without the functions, which send the same by themselves. */
const HEADERS = `/*
  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: same-origin
  Strict-Transport-Security: max-age=15552000
/part-*
  Cache-Control: public, max-age=31536000, immutable
`;

export function put(night: string, name: string): number {
  if (!/^\d{4}-\d\d-\d\d-[\w-]{1,30}$/.test(name)) throw new Error("A night's name is its day and the time it was made, as in 2026-12-22-f1-2230");
  rmSync(FILES, { recursive: true, force: true });
  mkdirSync(`${FILES}/n`, { recursive: true });
  for (const file of readdirSync("dist").filter(isServed)) cpSync(`dist/${file}`, `${FILES}/${file}`);
  cpSync(night, `${FILES}/n/${name}`, { recursive: true });
  writeFileSync(`${FILES}/_headers`, HEADERS);
  writeFileSync(`${FILES}/n/current`, name);
  return readdirSync(FILES, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;
}

if (import.meta.main) {
  const [night, name] = process.argv.slice(2);
  if (!night || !name) throw new Error("Say where the night's files are, and what the night is called");
  console.log(`${put(night, name)} files in ${FILES}`);
}
