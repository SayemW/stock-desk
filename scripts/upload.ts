// Sends to the host either the code with the page, or a night's files, with the host's own tool:
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/upload.ts code
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/upload.ts night NIGHT_DIR
// NIGHT_DIR is what scripts/night.ts makes. Afterwards the app is looked at from outside; where something is
// wrong, the version that was online when this began is put back, and it ends with an error.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { FILES, NIGHT_FILES, putNight, putPage } from "./host-files.ts";
import { run, type Step } from "./host-tool.ts";
import { addressesOf, faultOf, versionOf, WORKERS, type Addresses, type What } from "./look.ts";
import { putBack } from "./put-back.ts";

/** The tables go first: they only ever get more, so the version online can live with them. */
export function steps(what: What, { name = "", past = "" } = {}): Step[] {
  const deploy = { what: what === "code" ? "The app" : "The night's files", args: ["deploy", "--config", WORKERS[what].config, "--autoconfig=false", ...(name ? ["--message", name] : [])] };
  if (what === "code") {
    return [{ what: "The tables", args: ["d1", "migrations", "apply", "DB", "--remote"] }, { what: "The tables of past days", args: ["d1", "migrations", "apply", "PAST", "--remote"] }, deploy];
  }
  return [...(past ? [{ what: "Past days", args: ["d1", "execute", "PAST", "--remote", "--yes", "--file", past] }] : []), deploy];
}

interface Doing { run(step: Step): Promise<void>; version(name: string): Promise<string | null>; look(at: Addresses): Promise<string | null>; addresses(): Promise<Addresses>; say(line: string): void }
const FOR_REAL: Doing = {
  run, version: versionOf, addresses: addressesOf, say: console.log,
  look: (at) => faultOf(at, readFileSync(`${FILES}/main.js`, "utf8")),
};

/** Sends, looks, and goes back if there's something wrong. Throws unless the new version is online and right. */
export async function send(what: What, todo: readonly Step[], { run: doStep, version, look, addresses, say }: Doing = FOR_REAL): Promise<void> {
  const worker = WORKERS[what], before = await version(worker.name), at = await addresses();
  let fault: string | null;
  try {
    for (const step of todo) await doStep(step);
    fault = await look(at);
  } catch (err) {
    // The tool may have stopped after the code had gone online.
    fault = err instanceof Error ? err.message : "It couldn't be sent";
  }
  if (!fault) return;
  say(`Something is wrong: ${fault}`);
  const now = await version(worker.name).catch(() => null);
  if (before === null) throw new Error("There is no version before to go back to");
  if (now === before) throw new Error("The version before is still online");
  await doStep(putBack(before, worker.config));
  throw new Error("The version before is online again");
}

async function sendNight(folder: string) {
  const name = readFileSync(join(folder, "name"), "utf8").trim(), past = join(folder, "past.sql");
  console.log(`${putNight(join(folder, "files"), name)} files in ${NIGHT_FILES}`);
  // Which page is online isn't known here, only that one has to answer.
  await send("night", steps("night", { name, past: existsSync(past) ? past : "" }), { ...FOR_REAL, look: (at) => faultOf(at) });
}

if (import.meta.main) {
  const [what, folder = ""] = process.argv.slice(2);
  if (what === "code") {
    console.log(`${putPage()} files in ${FILES}`);
    await send("code", steps("code"));
  } else if (what === "night" && existsSync(join(folder, "name"))) await sendNight(resolve(folder));
  else throw new Error("Say what to send: code, or night and where its files are");
  console.log("Sent, and looked at from outside.");
}
