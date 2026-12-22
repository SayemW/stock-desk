// Who is signed in: their name in the menu, signing out, deleting the account, and the box that offers
// to sign in. On one's own computer there is no signing in, and nothing of this shows.
import { $ } from "./dom.ts";
import { el } from "./format.ts";
import { own } from "./keep.ts";
import { kindOf } from "./own-items.ts";
import { makeSync, serverFor } from "./sync.ts";

interface Me { signIn: boolean; id: number | null; name: string | null }

const EVERY = 60_000;
/** The stock and day on the page, for coming back to it: Google's way back has no room for them. */
const PLACE = "own-place";
const ENDED = "own-ended";

function signIn() {
  sessionStorage.setItem(PLACE, location.hash);
  location.assign("/auth/start?to=/");
}

/** To be called before the page reads its address. */
export function backToPlace() {
  const place = sessionStorage.getItem(PLACE);
  sessionStorage.removeItem(PLACE);
  if (place && !location.hash) history.replaceState(null, "", place);
}

/** One line in the corner. `offer` adds the button for signing in. */
function notice(text: string, offer: boolean) {
  const box = $("#notice"), away = el("button", "×", { "aria-label": "Close", title: "Close" }), go = el("button", "Sign in", { class: "go" });
  away.onclick = () => { box.hidden = true; };
  go.onclick = signIn;
  box.replaceChildren(el("span", text), ...(offer ? [go] : []), away);
  box.hidden = false;
}

/** The page starts afresh without the person's things, which come back when they sign in again. */
function ended() {
  own.ended();
  sessionStorage.setItem(ENDED, "yes");
  location.reload();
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

async function leave(path: string) {
  const response = await fetch(path, { method: "POST", headers: { "X-Person": own.person! } }).catch(() => null);
  if (response?.status === 412) return ended();
  // Without a session there's nothing left to end.
  if (!response || (!response.ok && response.status !== 401)) return alert("The server didn't answer. Please try again.");
  own.signedOut();
  location.reload();
}

function showMenu(name: string | null, sync: ReturnType<typeof makeSync>) {
  const box = $("#account");
  box.hidden = false;
  const button = (text: string, act: () => void) => {
    const one = el("button", text);
    one.onclick = act;
    return one;
  };
  if (name === null) return box.replaceChildren(button("Sign in", signIn));
  box.replaceChildren(
    el("span", name),
    button("Sign out", () => void (async () => {
      await sync.now();
      const left = own.unsent().length;
      if (left && !confirm(`${left === 1 ? "One change hasn't" : `${left} changes haven't`} reached the server and would be lost. Sign out all the same?`)) return;
      await leave("/auth/out");
    })()),
    button("Delete account…", () => {
      if (confirm("Delete your account with all lists, notes, screens, alerts, flags, drawn lines and layouts? This can't be undone. Backups of the server may hold them for a while longer.")) void leave("/auth/forget");
    }),
  );
}

function keepInStep(sync: ReturnType<typeof makeSync>) {
  own.onChange = sync.soon;
  document.addEventListener("visibilitychange", () => void sync.now());
  window.addEventListener("online", () => void sync.now());
  setInterval(() => { if (!document.hidden) void sync.now(); }, EVERY);
  void sync.now();
}

export async function startAccount() {
  // Signed in or out in another tab, or as someone else: this one shows the same.
  window.addEventListener("storage", ({ key, newValue }) => { if (key === "own-person" && newValue !== own.person) location.reload(); });
  document.addEventListener("sign-in-needed", () => {
    if (own.person === null) notice("Please sign in for that.", true);
    else ended();
  });
  const sync = makeSync(own, () => serverFor(own.person!), { ended, problem: (why) => notice(`Not kept on the server: ${why}`, false) });
  const me = await fetch("/auth/me").then((answer) => answer.json() as Promise<Me>).catch(() => null);
  if (!me) {
    // No connection just now. A copy that is here goes on being kept in step.
    if (own.person !== null) keepInStep(sync);
    return;
  }
  if (!me.signIn) return;
  showMenu(me.id === null ? null : me.name ?? "", sync);
  if (me.id === null) {
    if (own.person !== null) return ended();
    visiting();
    if (sessionStorage.getItem(ENDED)) notice("You're no longer signed in. Your things are back when you sign in again.", true);
    sessionStorage.removeItem(ENDED);
    return;
  }
  if (String(me.id) === own.person) return keepInStep(sync);
  try {
    await own.signedIn(String(me.id), serverFor(String(me.id)));
    location.reload();
  } catch {
    notice("Your things couldn't be fetched. Reload the page to try again; nothing is lost.", false);
  }
}
