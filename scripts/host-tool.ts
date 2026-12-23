// Runs the host's own tool, and lets of what it says only the harmless into the public log.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";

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
