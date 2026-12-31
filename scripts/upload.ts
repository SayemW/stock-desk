// Sends to the host either the code with the page, or a night's files, with the host's own tool:
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/upload.ts code
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/upload.ts night NIGHT_DIR
// NIGHT_DIR is what scripts/night.ts makes. Afterwards the app is looked at from outside; where something is
// wrong, the version that was online when this began is put back, and it ends with an error.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { FILES, NIGHT_FILES, putNight, putPage } from "./host-files.ts";
import { run, type Step } from "./host-tool.ts";
import { addressesOf, faultOf, messageOf, nightOnline, shut, versionsOf, WORKERS, type Addresses, type What } from "./look.ts";
import { putBack } from "./put-back.ts";
import { FORM, formOf } from "../src/shared/ready.ts";

/** The tables go first: they only ever get more, so the version online can live with them. */
export function steps(what: What, message: string, past = ""): Step[] {
  const deploy = { what: what === "code" ? "The app" : "The night's files", args: ["deploy", "--config", WORKERS[what].config, "--autoconfig=false", "--message", message] };
  if (what === "code") {
    return [{ what: "The tables", args: ["d1", "migrations", "apply", "DB", "--remote"] }, { what: "The tables of past days", args: ["d1", "migrations", "apply", "PAST", "--remote"] }, deploy];
  }
  return [...(past ? [{ what: "Past days", args: ["d1", "execute", "PAST", "--remote", "--yes", "--file", past] }] : []), deploy];
}

/** The code can only go online beside a night that it can read. Says what it waits for; null where it may go. */
export function waitsFor(night: string | null): string | null {
  if (night === null) return "Waits for the first night: its files come first, and the code right after them.";
  return formOf(night) === FORM ? null : "Waits for the next night: this code reads files of another form.";
}

interface Doing {
  run(step: Step): Promise<void>;
  versions(worker: string): Promise<string[]>;
  message(worker: string, version: string): Promise<string | null>;
  shut(what: What): Promise<string | null>;
  look(at: Addresses): Promise<string | null>;
  addresses(): Promise<Addresses>;
  say(line: string): void;
}
const FOR_REAL: Doing = {
  run, versions: versionsOf, message: messageOf, shut, addresses: addressesOf, say: console.log,
  look: (at) => faultOf(at, readFileSync(`${FILES}/main.js`, "utf8")),
};
/** What to do, for which Worker, and the message that its version carries. */
export interface Upload { what: What; todo: readonly Step[]; message: string }

const saying = (err: unknown) => (err instanceof Error ? err.message : "It couldn't be sent");

/** The first thing that went wrong or is wrong now; null where the new version is online and right. */
async function sent({ what, todo }: Upload, at: Addresses, doing: Doing): Promise<string | null> {
  let fault: string | null = null;
  try {
    for (const step of todo) await doing.run(step);
  } catch (err) {
    // The tool may have stopped after the version had gone online, so the rest is looked at all the same.
    fault = saying(err);
  }
  const open = await doing.shut(what).catch(saying);
  return open ?? fault ?? await doing.look(at).catch(saying);
}

/** Sends, looks, and goes back if there's something wrong. Throws unless the new version is online and right. */
export async function send(upload: Upload, doing: Doing = FOR_REAL): Promise<void> {
  const { name, config } = WORKERS[upload.what], [before] = await doing.versions(name), at = await doing.addresses();
  const fault = await sent(upload, at, doing);
  if (!fault) return;
  doing.say(`Something is wrong: ${fault}`);
  const [now, previous] = await doing.versions(name);
  if (now === before) throw new Error("Nothing new is online");
  if (!before) throw new Error("There is no version before to go back to");
  // A setting changed at the host, such as who is invited, makes a version too. Going back would undo it.
  if (!now || previous !== before || await doing.message(name, now) !== upload.message) throw new Error("Something else was changed at the host meanwhile, so nothing is put back");
  await doing.run(putBack(before, config));
  throw new Error("The version before is online again");
}

/**
 * Throws where a night of this name is online or was, as far back as the host lists them: browsers keep a night's files for good by its
 * name, and would never see the second. An older version that can't be asked about is no reason to hold a night back.
 */
export async function mustBeNewNight(name: string, { versions, message, say }: Pick<Doing, "versions" | "message" | "say"> = FOR_REAL): Promise<void> {
  const worker = WORKERS.night.name, [now, ...before] = [...new Set(await versions(worker))].filter(Boolean);
  const names = [now ? await message(worker, now) : null];
  for (const version of before) names.push(await message(worker, version).catch(() => (say("An earlier night's name couldn't be read"), null)));
  if (names.includes(name)) throw new Error("A night of this name is online or was before, and browsers that have it would keep the old files: it needs a new name");
}

async function sendNight(folder: string) {
  const name = readFileSync(join(folder, "name"), "utf8").trim(), past = join(folder, "past.sql");
  await mustBeNewNight(name);
  const isTurn = waitsFor(await nightOnline()) !== null;
  console.log(`${putNight(join(folder, "files"), name)} files in ${NIGHT_FILES}`);
  // Which page is online isn't known here, only that one has to answer.
  await send({ what: "night", todo: steps("night", name, existsSync(past) ? past : ""), message: name }, { ...FOR_REAL, look: (at) => faultOf(at) });
  // The code has waited for this night: the workflow sends it next.
  if (isTurn && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "turn=true\n");
}

async function sendCode() {
  const waits = waitsFor(await nightOnline());
  if (waits) return void console.log(waits);
  const { GITHUB_SHA: commit = "by hand", GITHUB_RUN_ID: id = Date.now(), GITHUB_RUN_ATTEMPT: attempt = 1 } = process.env;
  const message = `${commit} ${id}.${attempt}`;
  console.log(`${putPage()} files in ${FILES}`);
  await send({ what: "code", todo: steps("code", message), message });
  console.log("Sent, and looked at from outside.");
}

if (import.meta.main) {
  const [what, folder = ""] = process.argv.slice(2);
  if (what === "code") await sendCode();
  else if (what === "night" && existsSync(join(folder, "name"))) {
    await sendNight(resolve(folder));
    console.log("Sent, and looked at from outside.");
  } else throw new Error("Say what to send: code, or night and where its files are");
}
