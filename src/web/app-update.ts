// The desktop app's version in the menu (⋯), and the look for a newer one. Not on the website, which is always the newest.
import type { AppBridge, AppUpdate } from "../shared/app-update.ts";
import { $ } from "./dom.ts";
import { el } from "./format.ts";

/** While something goes on, it's asked how far, in ms. */
const AGAIN = 500;

/** Here and not with the other styles, so that nobody on the website fetches them. */
const STYLES = `
.menu > #app-update { display: flex; flex-wrap: wrap; align-items: center; gap: 0 4px; padding: 4px 4px 4px 10px; color: var(--dim); font-variant-numeric: tabular-nums; }
#app-update span { margin-right: auto; }
#app-update button { padding: 2px 6px; color: var(--ink); text-decoration: underline; text-underline-offset: 2px; white-space: nowrap; }
#app-update small { flex-basis: 100%; font-size: 12px; }
`;

interface Line { text: string; button?: "Check for updates" | "Look again" | "Restart now"; note?: string }

export function lineOf({ version, looks, what, next, percent = 0 }: AppUpdate): Line {
  const newer = next ? `Version ${next}` : "A newer version", goesOn = `Version ${version} goes on.`;
  if (!looks) return { text: `Version ${version}` };
  switch (what) {
    case "looking": return { text: "Looking for updates" };
    case "newest": return { text: `Up to date, version ${version}` };
    case "getting": return { text: percent < 100 ? `Getting version ${next}, ${percent}%` : `Trying version ${next}` };
    case "ready": return { text: `${newer} is ready`, button: "Restart now", note: "Or it opens at the next start." };
    case "offline": return { text: "Couldn't look, no connection", button: "Look again" };
    case "no room": return { text: `No room on the disk for ${next ?? "it"}`, button: "Look again", note: goesOn };
    case "refused": return { text: `${newer} doesn't start on this computer`, note: goesOn };
    case "failed": return { text: "The update couldn't be taken", button: "Look again", note: goesOn };
    default: return { text: `Version ${version}`, button: "Check for updates" };
  }
}

const isUnderWay = ({ what }: AppUpdate) => what === "looking" || what === "getting";

/** Notes are saved as they're written; a screen or a report isn't. */
const mayGo = () => !document.querySelector("dialog[open]") || confirm("Something is still open and isn't saved. Restart all the same?");

export function showAppUpdate(menu = $("#more"), app = (window as { stockDeskApp?: AppBridge }).stockDeskApp) {
  if (!app) return;
  const place = el("div", "", { id: "app-update" }), said = el("span", "", { role: "status" });
  document.head.append(el("style", STYLES));
  place.append(said);
  menu.append(place);
  // Its answer is given in the same place, so the menu stays open.
  place.addEventListener("click", (event) => event.stopPropagation());
  let timer = 0;

  function show(state: AppUpdate) {
    const { text, button, note } = lineOf(state), had = place.contains(document.activeElement);
    if (said.textContent !== text) said.textContent = text;
    place.replaceChildren(said);
    if (button) {
      const press = el("button", button);
      press.onclick = () => void (button === "Restart now" ? mayGo() && app!.restart() : app!.look().then(show));
      place.append(press);
      if (had) press.focus();
    }
    if (note) place.append(el("small", note));
    clearTimeout(timer);
    if (isUnderWay(state) && menu.matches(":popover-open")) timer = window.setTimeout(ask, AGAIN);
  }
  const ask = () => void app.howFar().then(show, () => {});
  menu.addEventListener("beforetoggle", (event) => { if ((event as ToggleEvent).newState === "open") ask(); });
  ask();
}
