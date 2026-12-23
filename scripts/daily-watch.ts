// After each daily build: opens an issue where a day is missing, and closes it once all is
// well again. GitHub sends the repository's owner a mail for both. One issue at a time, however long it takes.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { missingDay } from "../src/shared/due.ts";
import { newestDay, type Release } from "./daily-releases.ts";

/** Only someone who may write here can give an issue a label, so nobody else's is ever touched. */
const LABEL = "daily-data";
const TITLE = "The daily data needs a look";

export interface Issue { number: number; body: string }
type Step = { do: "open" | "edit"; body: string; number?: number } | { do: "close"; number: number; body: string } | null;

/**
 * What there is to say; null where all is well. One failed build is no reason for a mail while a later
 * start may still put it right. `run` is the address of this run's log.
 */
export function trouble({ day, failed, now, run }: { day: string | null; failed: boolean; now: number; run: string }): string | null {
  const missing = missingDay(day, now);
  if (!missing) return null;
  return [
    `The data of ${missing} should be out by now and isn't. The newest is ${day ? `of ${day}` : "missing altogether"}, and Stock Desk goes on with that.`,
    `${failed ? "The last build failed" : "The last build ended without an error"}: ${run}`,
    "The build tries again several times a night, and this issue closes by itself once the data is there. If it is still open after two days, somebody has to look.",
  ].join("\n\n");
}

/** What to do with the issue there is, if there is one. Later news changes its text, which sends no mail. */
export function nextStep(open: Issue | undefined, problem: string | null, day: string | null): Step {
  if (problem) return !open ? { do: "open", body: problem } : open.body === problem ? null : { do: "edit", number: open.number, body: problem };
  return open ? { do: "close", number: open.number, body: `All is well again: the data of ${day} is out.` } : null;
}

function act(step: NonNullable<Step>, gh: (args: string[], input?: string) => string) {
  const number = String(step.number);
  if (step.do === "edit") gh(["issue", "edit", number, "--body-file", "-"], step.body);
  else if (step.do === "close") gh(["issue", "close", number, "--comment", step.body]);
  else {
    gh(["label", "create", LABEL, "--force", "--description", "Opened and closed by the daily build"]);
    gh(["issue", "create", "--title", TITLE, "--label", LABEL, "--body-file", "-"], step.body);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const gh = (args: string[], input?: string) => execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] });
  const { RESULT, RUN = "" } = process.env;
  const day = newestDay(JSON.parse(gh(["release", "list", "--limit", "100", "--json", "tagName,isDraft"])) as Release[]);
  const problem = trouble({ day, failed: RESULT !== "success", now: Date.now(), run: RUN });
  const [open] = JSON.parse(gh(["issue", "list", "--label", LABEL, "--state", "open", "--json", "number,body"])) as Issue[];
  const step = nextStep(open, problem, day);
  console.log(problem ?? `All is well: the newest data is of ${day}.`);
  if (step) act(step, gh);
}
