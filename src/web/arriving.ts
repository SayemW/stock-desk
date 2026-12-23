// The one quiet sign in the top bar: data is on its way, or can't come. Where there's nothing to know, it isn't there.
import type { Arriving } from "../shared/arriving.ts";
import { missingDay } from "../shared/due.ts";
import { dayText, el, shortDay } from "./format.ts";

export interface Known {
  arriving?: Arriving | null;
  /** The session that prices and ratings are of. */
  day: string | null;
  /** The day of the company figures, where their daily update is late. */
  companies?: string | null;
  /** Something is being fetched or worked out: nothing counts as late meanwhile. */
  busy?: boolean;
}

export interface Sign {
  /** By which it's known that another begins. */
  what: Arriving["what"] | "late" | "done";
  text: string;
  /** For a narrow window. */
  short: string;
  title: string;
  /** How much of it is done, from 0 to 1. */
  part?: number;
}

const count = (n: number) => n.toLocaleString("en-US");
const GOES_ON = "If you close the app, it carries on where it stopped.";

function onItsWay({ what, from, minutes, done, of }: Arriving): Sign {
  const isFirst = what === "first", now = isFirst ? "Getting prices" : `Catching up${from ? ` from ${shortDay(from)}` : ""}`;
  return {
    what, part: of ? done / of : 0, short: isFirst ? now : "Catching up",
    text: now + (minutes ? `, about ${minutes} min left` : ""),
    title: `Closing prices of ${count(done)} of ${count(of)} stocks are there. ${isFirst ? "Changes, averages and screens on them come with these; the published ratings are there already." : "Stocks still waiting show no older numbers as today's."} A stock you open comes whole at once. ${GOES_ON}`,
  };
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

function stopped(what: "offline" | "refused", from: string | null, again: string | null): Sign {
  const day = from && shortDay(from), of = from ? `Prices are from ${dayText(from)}. ` : "";
  if (what === "offline") return { what, text: day ? `Offline, prices from ${day}` : "Offline", short: "Offline", title: `${of}There's no connection to the internet. What is here already works, and newer data comes once the connection is back.` };
  const old = day ? `Prices from ${day}` : "No prices yet";
  return { what, text: old + (again ? `, trying again at ${clock(again)}` : ""), short: old, title: `${of}Yahoo doesn't give out any right now. What is here already works, and the app keeps trying.` };
}

/** Nothing new where it should be by now. */
function late(day: string | null, companies: string | null | undefined, now: number): Sign | null {
  const missing = day && missingDay(day, now), old = missing ? day : companies;
  if (!old) return null;
  const text = `${missing ? "Prices" : "Company figures"} from ${shortDay(old)}`;
  return { what: "late", text, short: text, title: missing ? `Prices and ratings are of ${dayText(old)}. Those of ${dayText(missing)} are due.` : `Company figures are of ${dayText(old)}: their daily update is late.` };
}

/** What there is to know now; null where that's nothing. */
export function signOf({ arriving, day, companies, busy }: Known, isOnline: boolean, now: number): Sign | null {
  const what = arriving?.what;
  if (!isOnline || what === "offline") return stopped("offline", arriving?.from ?? day, null);
  if (what === "refused") return stopped(what, arriving!.from ?? day, arriving!.again);
  if (what === "first" || what === "behind") return onItsWay(arriving!);
  return what || busy ? null : late(day, companies, now);
}

/** What is said for a moment when `before` is over; null where it didn't end well, or isn't over. */
export function doneAfter(before: Sign["what"] | undefined, next: Sign | null): Sign | null {
  if (next || (before !== "first" && before !== "behind")) return null;
  const text = before === "first" ? "Prices ready" : "Up to date";
  return { what: "done", text, short: text, title: "The latest closing prices are there." };
}

const ARROW = "M13.5 8a5.5 5.5 0 1 1-1.7-4M12.5 1.5v3h-3", TICK = "M2.5 8.5l3.5 3.5 7.5-8", CLOCK = "M1.8 8a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0-12.4 0M8 4.5V8l2.5 1.5";
/** By what is said: the class, and the picture beside the words. */
const LOOKS: Record<Sign["what"], [string, string?]> = {
  first: ["moves", ARROW], behind: ["moves", ARROW], done: ["", TICK], late: ["old", CLOCK], refused: ["old", CLOCK], offline: [""], days: [""],
};
const picture = (path: string) => `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;

/** Here and not with the other styles, as a visit on which nothing is to be said needn't fetch them. */
const STYLES = `
#late { position: relative; min-width: 0; display: flex; gap: 6px; align-items: center; padding: 3px 0; color: var(--dim); font-variant-numeric: tabular-nums; }
#late[hidden], #late > span + span, #late.old > i { display: none; }
#late > span { overflow: hidden; text-overflow: ellipsis; }
#late s { position: absolute; bottom: 0; left: 0; height: 2px; background: var(--accent); }
#late > [role] { position: absolute; display: block; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@media (prefers-reduced-motion: no-preference) { .moves svg { animation: 2s linear infinite turn; } }
@keyframes turn { to { rotate: 1turn; } }
@media (max-width: 1180px) { #late > span { display: none; } #late > span + span { display: block; } }
/* Hardly any room: the picture alone. */
@media (max-width: 900px) { #late.old > i { display: inline; } #late > i:not(:empty) + span + span { display: none; } }
`;

const SHOWN = 3000;
/** A connection that's gone for less isn't worth a word. */
const MOMENT = 2000;

/** Draws it into `box`. What it returns is told what's known each time that may have changed, or nothing on a past day. */
export function makeSign(box: HTMLElement) {
  // Read out where it begins and ends, not with each minute.
  const read = el("span", "", { role: "status" }), long = el("span"), short = el("span"), icon = el("i"), line = el("s");
  const styles = new CSSStyleSheet();
  styles.replaceSync(STYLES);
  document.adoptedStyleSheets.push(styles);
  let known: Known | undefined, shown: Sign | null = null, timer: number | undefined;
  box.replaceChildren(icon, long, short, line, read);
  box.hidden = true;

  function draw(sign: Sign | null) {
    if (sign?.what !== shown?.what) {
      const [name, path] = sign ? LOOKS[sign.what] : [""];
      box.className = name;
      icon.innerHTML = path ? picture(path) : "";
      read.textContent = sign ? sign.text.replace(/, about .*/, "") : "";
    }
    shown = sign;
    box.hidden = !sign;
    if (!sign) return;
    long.textContent = sign.text;
    short.textContent = sign.short;
    box.title = sign.title;
    line.style.width = `${100 * (sign.part ?? 0)}%`;
  }

  function look() {
    if (!known) {
      clearTimeout(timer);
      return draw(null);
    }
    const next = signOf(known, navigator.onLine, Date.now()), done = doneAfter(shown?.what, next);
    // It has its moment, unless there's something newer to know.
    if (shown?.what === "done" && !next) return;
    clearTimeout(timer);
    draw(done ?? next);
    if (done) timer = window.setTimeout(() => draw(null), SHOWN);
  }
  addEventListener("online", look);
  addEventListener("offline", () => setTimeout(look, MOMENT));

  return (now?: Known) => {
    known = now;
    look();
  };
}
