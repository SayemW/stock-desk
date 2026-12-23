// Puts an earlier upload back in place of the present one, with the host's own tool:
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/put-back.ts code|night [VERSION]
// `code` is the code with the page, `night` the night's files. The databases stay as they are. The settings typed in at
// the host go back too, to what they were then: who is invited, for one. Without VERSION it's the one before; a
// second time that would be the one just left.
import { run, type Step } from "./host-tool.ts";
import { WORKERS } from "./look.ts";

/** `version` as the host names it, or nothing for the one before; `config` says of which Worker. */
export function putBack(version: string, config: string = WORKERS.code.config): Step {
  if (version && !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(version)) throw new Error("A version is written as the host lists it, 36 letters, digits and dashes");
  return { what: "The version before", args: ["rollback", ...(version ? [version] : []), "--config", config, "--yes", "--message", "Put back"], must: "has been deployed to 100% of traffic" };
}

if (import.meta.main) {
  const [what, version = ""] = process.argv.slice(2);
  if (what !== "code" && what !== "night") throw new Error("Say what to put back, code or night");
  await run(putBack(version.trim(), WORKERS[what].config));
  console.log("Put back.");
}
