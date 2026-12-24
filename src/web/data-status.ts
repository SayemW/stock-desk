// The place in the top bar for how the data stands: what is on its way (arriving.ts), and otherwise what the data is
// from (data-line.ts). A click opens a card with more of it.
import type { Market } from "../shared/types.ts";
import { api } from "./api.ts";
import { doneAfter, signOf, type Known, type Sign } from "./arriving.ts";
import { asOf, cardOf, isNear, lineOf, type State } from "./data-line.ts";
import { expectedNow, readExpected } from "./expected.ts";
import { lookOftenWhile } from "./files.ts";
import { el } from "./format.ts";
import { opensUnder } from "./menu.ts";
import { pastDay } from "./past.ts";

const ARROW = "M13.5 8a5.5 5.5 0 1 1-1.7-4M12.5 1.5v3h-3", TICK = "M2.5 8.5l3.5 3.5 7.5-8", CLOCK = "M1.8 8a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0-12.4 0M8 4.5V8l2.5 1.5";
const DOT = "M5 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0";
/** By what is said: the class, and the picture beside the words. */
const LOOKS: Record<Sign["what"], [string, string?]> = {
  first: ["moves", ARROW], behind: ["moves", ARROW], done: ["", TICK], refused: ["old", CLOCK], offline: [""], days: [""],
  live: ["live", DOT], waiting: ["", ARROW], fresh: ["", TICK], ratings: ["old", CLOCK],
};
const picture = (path: string) => `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;

/** Here and not with the other styles, so that the page's first visit needn't fetch them. */
const STYLES = `
#late { position: relative; min-width: 0; display: flex; gap: 6px; align-items: baseline; padding: 3px 6px; border-color: transparent; background: none; color: var(--dim); font-variant-numeric: tabular-nums; }
#late:hover { background: var(--panel); }
#late[hidden], #late > span + span, #late.old > i { display: none; }
#late > span { overflow: hidden; text-overflow: ellipsis; }
/* On the middle of the small letters, whatever the font. */
#late i { display: block; line-height: 0; }
#late svg { display: inline; margin: -3px 0; vertical-align: middle; }
#late s { position: absolute; bottom: 0; left: 0; height: 2px; background: var(--accent); }
.live .icon { color: var(--up); fill: currentColor; }
#late-said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
#data-card dl { display: grid; grid-template-columns: auto auto; gap: 4px 16px; margin: 0; padding: 6px 10px; }
#data-card dt { color: var(--dim); }
#data-card dd { margin: 0; font-variant-numeric: tabular-nums; }
@media (max-width: 480px) { #data-card dl { grid-template-columns: auto; } #data-card dd { margin-bottom: 4px; } }
@media (prefers-reduced-motion: no-preference) { .moves svg { animation: 2s linear infinite turn; } }
@keyframes turn { to { rotate: 1turn; } }
@media (max-width: 1180px) { #late > span { display: none; } #late > span + span { display: block; } }
/* Hardly any room: the picture alone. */
@media (max-width: 900px) { #late.old > i { display: block; } #late > i:not(:empty) + span + span { display: none; } }
/* The top bar has two lines there; the first is full. */
@media (max-width: 760px) { #late { order: 1; } header .report-actions { order: 2; } }
`;

const SHOWN = 3000;
/** A connection that's gone for less isn't worth a word. */
const MOMENT = 2000;
/** With no news, the hour alone changes what is to be said. */
const LOOK = 20_000;

let state: State | null = null;
/** For the printed page; a past day's prices and ratings are of that day. */
export const printedAsOf = () => asOf({ day: pastDay() ?? state?.day ?? null, newest: state?.newest ?? 0 });

/** An answer about the times counts for so long: at home the company figures come hours after the ratings. */
const HOLDS = 10 * 60_000;
const AFTER_FAILURE = 60_000;

/** The times aren't in what the page asks for anyway, so they're fetched when they're needed. */
function makeTimes(there: () => void) {
  let asked: string | null = null, next = 0, found: Pick<Market, "times" | "figuresDay"> = {};
  return (day: string | null, isOpening = false) => {
    const now = Date.now();
    if (day && (isOpening || asked !== day || now >= next)) {
      asked = day;
      next = now + HOLDS;
      api<Market>("market").then(({ times, figuresDay }) => { found = { times, figuresDay }; there(); }, () => { next = now + AFTER_FAILURE; });
    }
    return found;
  };
}

function makeCard(box: HTMLButtonElement, rows: (isOpening: boolean) => [string, string][]) {
  const card = el("div", "", { id: "data-card", class: "menu", role: "dialog", "aria-label": "What the data is from" }), list = el("dl");
  let said = "";
  function fill(isOpening = false) {
    const now = rows(isOpening), text = JSON.stringify(now);
    if (text === said) return;
    said = text;
    list.replaceChildren(...now.flatMap(([what, when]) => [el("dt", what), el("dd", when)]));
  }
  card.append(list);
  box.after(card);
  box.setAttribute("aria-haspopup", "dialog");
  opensUnder(box, card, () => fill(true));
  return () => { if (card.matches(":popover-open")) fill(); };
}

/** Only where something begins or ends: not each minute, nor what was so when the page opened. */
const isNews = (sign: Sign, before: Sign | null) => (sign.what === "fresh" ? !!before : !["live", "waiting", "ratings"].includes(sign.what));

/** The line itself, and what a screen reader hears of it. */
function makeLine(box: HTMLButtonElement) {
  const long = el("span"), short = el("span"), icon = el("i"), part = el("s"), read = el("span", "", { id: "late-said", role: "status" });
  let shown: Sign | null = null;
  box.replaceChildren(icon, long, short, part);
  box.after(read);
  function draw(sign: Sign | null) {
    if (sign?.what !== shown?.what) {
      const [name, path] = sign ? LOOKS[sign.what] : [""];
      box.className = name;
      icon.innerHTML = path ? picture(path) : "";
      if (sign && isNews(sign, shown)) read.textContent = sign.text.replace(/, about .*/, "");
    }
    shown = sign;
    box.hidden = !sign;
    if (!sign) return;
    long.textContent = sign.text;
    short.textContent = sign.short;
    box.title = sign.title;
    box.setAttribute("aria-label", sign.text);
    part.style.width = `${100 * (sign.part ?? 0)}%`;
  }
  return { draw, shown: () => shown?.what };
}

/** Draws it into `box`. What it returns is told what's known and when the newest price traded, each time that may have changed; on a past day nothing is known. */
export function makeStatus(box: HTMLButtonElement) {
  const styles = new CSSStyleSheet();
  styles.replaceSync(STYLES);
  document.adoptedStyleSheets.push(styles);
  let timer: number | undefined;
  const { draw, shown } = makeLine(box);
  const timesOf = makeTimes(() => look());
  const fillCard = makeCard(box, (isOpening) => (state ? cardOf({ ...state, ...timesOf(state.day, isOpening), expected: expectedNow() }, Date.now()) : []));

  let times: ReturnType<typeof timesOf> = {};
  // Not on a past day, and no longer once the new ratings are there.
  lookOftenWhile(() => !!state && isNear({ ...state, ...times, expected: expectedNow() }, Date.now()));

  function lineNow(): Sign | null {
    const now = Date.now(), plain = lineOf(state!, now);
    if (plain?.what !== "waiting" && plain?.what !== "ratings") return plain;
    times = timesOf(state!.day);
    return lineOf({ ...state!, ...times, expected: expectedNow() }, now);
  }

  function look() {
    if (!state) {
      clearTimeout(timer);
      timer = undefined;
      return draw(null);
    }
    const sign = signOf(state, navigator.onLine), done = doneAfter(shown(), sign);
    // It has its moment, unless there's something newer to know.
    if (timer !== undefined && !sign) return;
    clearTimeout(timer);
    timer = undefined;
    draw(sign ?? done ?? lineNow());
    if (done) timer = window.setTimeout(() => { timer = undefined; look(); }, SHOWN);
    fillCard();
  }
  readExpected();
  document.addEventListener("expected", () => { readExpected(); look(); });
  addEventListener("online", look);
  addEventListener("offline", () => setTimeout(look, MOMENT));
  setInterval(look, LOOK);

  return (known: Known | undefined, newest: number) => {
    state = known ? { ...known, newest } : null;
    look();
  };
}
