// Puts an earlier upload back in place of the present one, with the host's own tool:
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/put-back.ts [VERSION]
// Code, page and the night's files go back together. The databases stay as they are. The settings typed in at
// the host go back too, to what they were then: who is invited, for one. Without VERSION it's the one before; a
// second time that would be the one just left.
import { run, type Step } from "./upload.ts";

/** `version` as the host names it, or nothing for the one before. */
export function putBack(version: string): Step {
  if (version && !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(version)) throw new Error("A version is written as the host lists it, 36 letters, digits and dashes");
  return { what: "The version before", args: ["rollback", ...(version ? [version] : []), "--yes", "--message", "Put back"], must: "has been deployed to 100% of traffic" };
}

if (import.meta.main) {
  await run(putBack(process.argv[2]?.trim() ?? ""));
  console.log("Put back.");
}
