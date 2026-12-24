// After each daily build: opens an issue where a day is missing, and closes it once all is
// well again. GitHub sends the repository's owner a mail for both. One issue at a time, however long it takes.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { missingDay } from "../src/shared/due.ts";
import { dataNow } from "./data-release.ts";

/** Only someone who may write here can give an issue a label, so nobody else's is ever touched. */
const LABEL = "daily-data";
const TITLE = "The daily data needs a look";
/** Whoever an issue is assigned to gets a mail, however they follow the repository. */
const OWNER = process.env.GITHUB_REPOSITORY_OWNER ?? "";

export interface Issue { number: number; body: string }
type Step = { do: "open" | "edit"; body: string; number?: number } | { do: "close"; number: number; body: string } | null;

/** What the issue says; null where all is well. `run` is the address of this run's log. */
export function trouble(day: string | null, now: number, run: string): string | null {
  const missing = missingDay(day, now);
  return missing && `The data of ${missing} is missing: ${run}`;
}

/** A build by hand to mend a day that is out: where it fails, the day is there all the same, and nothing else would tell. */
export const unmended = (forced: boolean, result: string, run: string): string | null =>
  (forced && result !== "success" ? `A day was to be built once more, and that failed: ${run}` : null);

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
    gh(["issue", "create", "--title", TITLE, "--label", LABEL, "--assignee", OWNER, "--body-file", "-"], step.body);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const gh = (args: string[], input?: string) => execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] });
  const { RUN = "", FORCE = "", RESULT = "" } = process.env;
  // A day that was taken back is missing, too.
  const day = dataNow((...args) => gh(args))?.day ?? null;
  const problem = trouble(day, Date.now(), RUN) ?? unmended(FORCE === "true", RESULT, RUN);
  const [open] = JSON.parse(gh(["issue", "list", "--label", LABEL, "--state", "open", "--json", "number,body"])) as Issue[];
  const step = nextStep(open, problem, day);
  console.log(problem ?? `All is well: the newest data is of ${day}.`);
  if (step) act(step, gh);
}
