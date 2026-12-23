// Who is signed in: their name in the menu, signing out, deleting the account, and the box that offers
// to sign in. On one's own computer there is no signing in, and nothing of this shows.
import { $ } from "./dom.ts";
import { el } from "./format.ts";
import { own } from "./keep.ts";
import { kindOf } from "./own-items.ts";
import { ENDED, forgetFiles, goSignIn, WORKER } from "./place.ts";
import { endSession, makeSync, serverFor } from "./sync.ts";

interface Me { signIn: boolean; id: number | null; name: string | null; /** Whether the app is theirs, at its public address. */ isOwner?: boolean }

/** Also on coming back to the page. Each time is one of the calls that a day has for everybody. */
const EVERY = 5 * 60_000;

/** One line in the corner. `offer` adds the button for signing in. */
function notice(text: string, offer: boolean) {
  const box = $("#notice"), away = el("button", "×", { "aria-label": "Close", title: "Close" }), go = el("button", "Sign in", { class: "go" });
  away.onclick = () => { box.hidden = true; };
  go.onclick = goSignIn;
  box.replaceChildren(el("span", text), ...(offer ? [go] : []), away);
  box.hidden = false;
}

/** The page starts afresh without the person's things, which come back when they sign in again. */
function ended() {
  own.ended();
  sessionStorage.setItem(ENDED, "yes");
  void forgetFiles().finally(() => location.reload());
}

/** A visitor may look at all there is; what they make is kept in the browser until they sign in. */
function visiting() {
  let asked = false;
  const ask = () => {
    if (!asked) notice("Sign in to keep this. Until then it's in this browser only.", true);
    asked = true;
  };
  own.onHere = (key) => {
    const kind = kindOf(key);
    // How the page is set up isn't worth a question.
    if (kind !== null && kind !== "setting" && kind !== "part") ask();
  };
}

/** `person` is who the session is for: where their things couldn't be fetched, the copy here is nobody's, or another's. */
async function leave(path: string, person: string) {
  const left = await endSession(path, person);
  if (left === "someone else") return ended();
  if (left === "no answer") return alert("The server didn't answer. Please try again.");
  if (own.person === person) own.signedOut();
  await forgetFiles();
  location.reload();
}

function showMenu({ id, name, isOwner }: Me, sync: ReturnType<typeof makeSync>) {
  const box = $("#account");
  box.hidden = false;
  const button = (text: string, act: () => void) => {
    const one = el("button", text);
    one.onclick = act;
    return one;
  };
  if (id === null) return box.replaceChildren(button("Sign in", goSignIn));
  const person = String(id);
  box.replaceChildren(
    el("span", name ?? ""),
    ...(isOwner ? [button("Numbers", () => location.assign("/numbers")), button("Invited people", () => location.assign("/invited"))] : []),
    button("Sign out", () => void (async () => {
      const here = own.person === person;
      if (here) await sync.now();
      const only = here ? own.onlyHere().length : 0;
      if (only && !confirm(`${only === 1 ? "One thing is" : `${only} things are`} only in this browser and would be lost. Sign out all the same?`)) return;
      await leave("/auth/out", person);
    })()),
    button("Delete account…", () => {
      if (confirm("Delete your account with all lists, notes, screens, alerts, flags, drawn lines and layouts? This can't be undone. Backups of the server may hold them for a while longer.")) void leave("/auth/forget", person);
    }),
  );
}

const KINDS: Record<string, string> = { screen: "screens", star: "favourites", alert: "alerts", note: "notes", lines: "drawings", flag: "flags", layout: "layouts", setting: "settings" };

/** What the account had no room for is said once in each tab, and again when it's another number. */
function sayLeft() {
  const left = own.left(), said = "own-left-said";
  if (!left.length || sessionStorage.getItem(said) === String(left.length)) return;
  sessionStorage.setItem(said, String(left.length));
  const kinds = Map.groupBy(left, (id) => KINDS[id.slice(0, id.indexOf("/"))] ?? "others");
  const what = [...kinds].map(([kind, ids]) => `${ids.length} of your ${kind}`).join(", ");
  notice(`No room in your account for ${what}: kept in this browser only. Delete some to make room.`, false);
}

function keepInStep(sync: ReturnType<typeof makeSync>) {
  own.onChange = sync.soon;
  document.addEventListener("visibilitychange", () => void sync.now());
  window.addEventListener("online", () => void sync.now());
  setInterval(() => { if (!document.hidden) void sync.now(); }, EVERY);
  void sync.now().then(sayLeft);
}

/** The worker keeps the page for when there is no network. Told at each visit, as another build may be there. */
async function keepForOffline() {
  await navigator.serviceWorker?.register(WORKER);
  (await navigator.serviceWorker?.ready)?.active?.postMessage("keep");
}

export async function startAccount() {
  // Signed in or out in another tab, or as someone else: this one shows the same.
  window.addEventListener("storage", ({ key, newValue }) => { if (key === "own-person" && newValue !== own.person) location.reload(); });
  document.addEventListener("sign-in-needed", () => {
    if (own.person === null) notice("Please sign in for that.", true);
    else ended();
  });
  const usedUp = (why: string) => notice(`${why} Notes, drawings and settings changed until then stay in this browser and are sent later.`, false);
  document.addEventListener("used-up", (event) => usedUp((event as CustomEvent<string>).detail));
  const sync = makeSync(own, () => serverFor(own.person!), { ended, usedUp, problem: (why) => notice(`Not kept on the server: ${why}`, false) });
  const me = await fetch("/auth/me").then((answer) => answer.json() as Promise<Me>).catch(() => null);
  if (!me) {
    // No connection just now. A copy that is here goes on being kept in step.
    if (own.person !== null) keepInStep(sync);
    return;
  }
  if (!me.signIn) return;
  showMenu(me, sync);
  if (me.id === null) {
    if (own.person !== null) return ended();
    void forgetFiles();
    visiting();
    if (sessionStorage.getItem(ENDED)) notice("You're no longer signed in. Your things are back when you sign in again.", true);
    sessionStorage.removeItem(ENDED);
    return;
  }
  if (String(me.id) === own.person) {
    void keepForOffline();
    return keepInStep(sync);
  }
  try {
    await own.signedIn(String(me.id), serverFor(String(me.id)));
    location.reload();
  } catch {
    notice("Your things couldn't be fetched. Reload the page to try again; nothing is lost.", false);
  }
}
