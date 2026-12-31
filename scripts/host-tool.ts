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

/** Without a log of its own on the disk: it would hold the statements. */
const ENV = { ...process.env, CI: "1", WRANGLER_WRITE_LOGS: "false" };

/** `must`: what the tool has to have said, where it ends without an error though it did nothing. */
export interface Step { what: string; args: string[]; must?: string }

export function run({ what, args, must }: Step): Promise<void> {
  console.log(what);
  let isDone = !must;
  const tool = spawn("node_modules/.bin/wrangler", args, { cwd: "host", stdio: ["ignore", "pipe", "pipe"], env: ENV });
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

/** The number of an error in what the tool says, and nothing else of it. */
const errorIn = (said: string) => /\bcode"?: ?"?(\d+)/.exec(said)?.[1];

/**
 * The tool's answer to a question. It can be prices: it goes to the caller and never into the log, and of an error
 * only its number does, as its text can quote the question.
 */
export async function ask(args: readonly string[]): Promise<unknown> {
  const tool = spawn("node_modules/.bin/wrangler", [...args, "--json"], { cwd: "host", stdio: ["ignore", "pipe", "pipe"], env: ENV });
  const said: Buffer[] = [], wrong: Buffer[] = [];
  tool.stdout.on("data", (part: Buffer) => said.push(part));
  tool.stderr.on("data", (part: Buffer) => wrong.push(part));
  const code = await new Promise((done, failed) => {
    tool.once("error", () => failed(new Error("The host's tool can't be started")));
    tool.once("close", done);
  });
  const text = Buffer.concat(said).toString();
  if (code !== 0) throw new Error(`The host's tool ended with ${String(code)}, error ${errorIn(text) ?? errorIn(Buffer.concat(wrong).toString()) ?? "without a number"}`);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // The parser's own message quotes the text.
    throw new Error("The host's tool gave an answer that can't be read");
  }
}
