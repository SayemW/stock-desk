// Sends the app and a night's files to the host, with the host's own tool:
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/upload.ts NIGHT_DIR
// NIGHT_DIR has the ready-made files in `files`, the night's name in `name`, and maybe `past.sql` for the database
// of past days. The page changes over at once: the host takes new files and code together, or not at all.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";
import { FILES, put } from "./host-files.ts";

/** What may be in the public log. The tool's other lines could hold the account's address or a statement's own text. */
const TOLD = [
  /Total Upload: [\d.]+ KiB \/ gzip: [\d.]+ KiB/, /Uploaded \d+ of \d+ assets?/, /Worker Startup Time: \d+ ms/, /No migrations to apply!/,
  /has been deployed to 100% of traffic/,
  // Of an error only its number.
  /\[code: \d+\]/,
];
/** The part of a line that may be in the log, and never what stands around it; null where there is none. */
export function told(line: string): string | null {
  const plain = stripVTControlCharacters(line);
  return TOLD.map((one) => one.exec(plain)?.[0]).find(Boolean) ?? null;
}

/** `must`: what the tool has to have said, where it ends without an error though it did nothing. */
export interface Step { what: string; args: string[]; must?: string }

/** In this order: the tables have to be there before the code that asks for them. */
export function steps(night: string, hasPast: boolean): Step[] {
  return [
    { what: "The tables", args: ["d1", "migrations", "apply", "DB", "--remote"] },
    { what: "The tables of past days", args: ["d1", "migrations", "apply", "PAST", "--remote"] },
    ...(hasPast ? [{ what: "Past days", args: ["d1", "execute", "PAST", "--remote", "--yes", "--file", join(night, "past.sql")] }] : []),
    { what: "The app and the night's files", args: ["deploy", "--autoconfig=false"] },
  ];
}

export function run({ what, args, must }: Step): Promise<void> {
  console.log(what);
  let isDone = !must;
  const tool = spawn("node_modules/.bin/wrangler", args, { cwd: "host", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1" } });
  for (const stream of [tool.stdout, tool.stderr]) {
    createInterface(stream).on("line", (line) => {
      const say = told(line);
      if (must && say === must) isDone = true;
      if (say) console.log(`  ${say}`);
    });
  }
  return new Promise((done, failed) => {
    tool.once("error", () => failed(new Error(`${what}: the host's tool can't be started`)));
    tool.once("close", (code) => (code === 0 && isDone ? done() : failed(new Error(`${what}: the host's tool ended with ${code}${code === 0 ? " and hasn't done it" : ""}`))));
  });
}

if (import.meta.main) {
  const night = resolve(process.argv[2] ?? "");
  if (!process.argv[2] || !existsSync(join(night, "name"))) throw new Error("Say where the night's files are");
  console.log(`${put(join(night, "files"), readFileSync(join(night, "name"), "utf8").trim())} files in ${FILES}`);
  for (const step of steps(night, existsSync(join(night, "past.sql")))) await run(step);
  console.log("Sent.");
}
