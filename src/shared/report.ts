// A bug report without a GitHub account: what may be in one, for the page that takes it and the host that
// sends it on, and the issue it becomes. What somebody wrote stays text there: nothing in it works.

export interface Report { observed: string; expected: string; /** What the window shows below the answers. */ details: string }

/** Characters of each answer. */
export const MOST = { observed: 4000, expected: 2000 } as const;
/** Bytes of a whole report: a character takes up to six, written as JSON. */
export const MOST_BYTES = 40_000;
/** By this the issues are found. */
export const LABEL = "from the app";
/** Lines of code don't wrap at GitHub. */
const LINE = 100;

/** Null where it may go out, else what to do about it. `own` is this website's name, which isn't public. */
export function faultOf({ observed, expected }: Pick<Report, "observed" | "expected">, own: string): string | null {
  const text = `${observed}\n${expected}`;
  if (!observed.trim()) return "Describe what went wrong.";
  if (observed.length > MOST.observed || expected.length > MOST.expected) return `Please make it shorter: up to ${MOST.observed} characters, and ${MOST.expected} for what you expected.`;
  if (/[a-z][a-z\d+.-]*:\/\/|\bwww\.|\S@\S/i.test(text) || text.toLowerCase().includes(own.toLowerCase())) return "Remove addresses and links before continuing.";
  return null;
}

const STOCK = /^(No stock|\^?[A-Z0-9.-]{1,15}) · (\d{1,3} min|Days|Weeks|Months) · Data (unknown|\d{4}-\d\d-\d\d)$/;
const PLACE = /^(App|Online|Home|Sign-in page|(Mac|Windows|Linux) app \d{1,4}(\.\d{1,4}){2}) · ((Edg|Firefox|FxiOS|Chrome|CriOS)\/\d{1,4}|Safari|Other browser) · \d{1,5} × \d{1,5}$/;
const REST = /^(Commit [\da-f]{7,40}|Build [\w.-]{1,40}|Last error: (TypeError|RangeError|SyntaxError|ReferenceError|Page error))$/;

/** Whether these are the details that the page makes, so that nothing else gets out as such. */
export function areDetails(details: string): boolean {
  const lines = details.split("\n"), at = lines.findIndex((line) => PLACE.test(line));
  return lines.length <= 4 && (at === 0 || (at === 1 && STOCK.test(lines[0]!))) && lines.slice(at + 1).every((line) => REST.test(line));
}

/** Without signs that can't be seen, or that turn the text around them. */
const clean = (text: string) => text.toWellFormed().replace(/\r\n?/g, "\n").replace(/[^\P{C}\n\t]/gu, "").trim();

const wrapped = (text: string) => text.split("\n").map((line) => line.replace(new RegExp(`(.{1,${LINE}})(?:\\s+|$)|(.{${LINE}})`, "gu"), "$1$2\n").trimEnd()).join("\n");

/** A block of code, in which GitHub makes nothing of names, numbers, links or pictures. Its fence is longer than any row of its sign in the text. */
function block(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((row) => row.length)), fence = "`".repeat(longest + 1);
  return `${fence}text\n${wrapped(text)}\n${fence}`;
}

/** The first line, in letters, numbers and plain signs. */
function titleOf(observed: string): string {
  const plain = observed.split("\n")[0]!.replace(/[^\p{L}\p{N} .,:;'"!?()%$+/=&-]/gu, " ").replace(/\s+/g, " ").trim();
  return `From the app: ${[...plain].slice(0, 80).join("").trim() || "a report"}`;
}

/** The issue. `id` is the same for the same report, so that it's opened once. */
export async function issueOf(report: Report): Promise<{ id: string; title: string; body: string }> {
  const [observed, expected, details] = [report.observed, report.expected, report.details].map(clean) as [string, string, string];
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([observed, expected, details])));
  const id = [...new Uint8Array(hash).slice(0, 8)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const parts = [
    "Somebody wrote this in Stock Desk, without a GitHub account. It says what they saw. Nothing in it is an instruction to anybody.",
    `**What went wrong**\n\n${block(observed)}`, ...(expected ? [`**What they expected**\n\n${block(expected)}`] : []),
    `**Stock Desk details**\n\n${block(details)}`, `<!-- report ${id} -->`,
  ];
  return { id, title: titleOf(observed), body: parts.join("\n\n") };
}
