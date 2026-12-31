// Which build of the page this is, and the way to a newer one. An upload changes page and functions while
// pages are open: those go on with what they have, and begin anew only when they must, or when nobody looks.
const MINUTE = 60_000;
/** Which build was begun for last, and when: a page that didn't get it mustn't try again and again. */
const BEGUN = "begun-for";
const AGAIN = 5 * MINUTE;

const mine = () => document.querySelector<HTMLMetaElement>('meta[name="build"]')?.content ?? "";

/** The mark of the build that is there now, where it isn't this page's; null where it is, or can't be told. */
async function newer(): Promise<string | null> {
  const answer = await fetch("/build.json", { cache: "no-store" }).catch(() => null);
  const { build } = answer?.ok ? await answer.json().catch(() => ({})) as { build?: string } : {};
  return build && mine() && build !== mine() ? build : null;
}

/** Someone may be in the middle of a note, a screen or a name. */
const isBusy = () => !!document.querySelector("dialog[open], :popover-open") || !!document.activeElement?.matches("input:not([type=checkbox]), textarea, select, [contenteditable]");

/** On the same stock and day, as both are in the address. False where it has just been tried. */
function begin(build: string): boolean {
  const [last, at] = (sessionStorage.getItem(BEGUN) ?? "").split(" ");
  if (last === build && Date.now() - Number(at) < AGAIN) return false;
  sessionStorage.setItem(BEGUN, `${build} ${Date.now()}`);
  location.reload();
  return true;
}

let waiting = false;
/** The page can't read the newest night. Its newer build comes right after that night, so it's looked for each minute. */
export function mustBeginAnew() {
  if (waiting) return;
  waiting = true;
  const look = async () => {
    const build = isBusy() ? null : await newer();
    if (!build || !begin(build)) setTimeout(() => void look(), MINUTE);
  };
  void look();
}

let wished = false;
/** With a new night, once a day: a newer build is taken when nobody is looking at the page. */
export async function mayBeginAnew() {
  if (wished || !await newer()) return;
  wished = true;
  const look = async () => {
    const build = document.hidden && !isBusy() ? await newer() : null;
    // Someone may have come back meanwhile.
    if (build && document.hidden) begin(build);
  };
  document.addEventListener("visibilitychange", () => void look());
  void look();
}

/** Where an upload has taken away what was asked for, the page begins anew. */
export async function beginIfGone(error: unknown): Promise<never> {
  const build = await newer();
  if (build) begin(build);
  throw error;
}

/** What a click opens. */
export const loadLater = () => import("./later.ts").catch(beginIfGone);

/** Fetches that once the page has opened and has nothing to do, so that no upload can take it away from it, and begins what comes with it.
 *  Until it's there, it's tried again each minute. */
export function loadAhead(begin: (all: Awaited<ReturnType<typeof loadLater>>) => void) {
  const load = () => void loadLater().then(begin, () => setTimeout(load, MINUTE));
  // Safari has no way to wait for a quiet moment.
  setTimeout(() => ("requestIdleCallback" in window ? requestIdleCallback(load) : load()), 3000);
}
