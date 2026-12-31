// Beside the date in the top bar: which past day the page shows, and the way there and back.
import { newYork } from "../shared/calendar.ts";
import type { PastDay } from "../shared/past-day.ts";
import { api } from "./api.ts";
import { el } from "./format.ts";
import { pastDay, setPastDay } from "./past.ts";

type Go = (day: string | null) => unknown;

const longDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function button(text: string, title: string, act: () => void) {
  const made = el("button", text, { type: "button", title });
  made.onclick = act;
  return made;
}

function chooser(session: PastDay | null, go: Go) {
  const input = el("input", "", { type: "date", "aria-label": "Day to show", max: session?.last ?? newYork(Date.now()).day });
  if (session) {
    input.value = session.day;
    input.min = session.first;
  }
  const form = el("form");
  form.append(input, el("button", "Show", { type: "submit" }));
  form.onsubmit = (event) => {
    event.preventDefault();
    if (input.value) go(input.value);
  };
  return form;
}

const problemText = (problem: string) => el("span", problem, { class: "problem", role: "alert" });

/** Which day to show, asked while the page shows the latest or another past day. */
const asking = (session: PastDay | null, problem: string, go: Go, cancel: () => void) =>
  [chooser(session, go), button("Cancel", session ? "Stay with this day" : "Stay with the latest prices", cancel), problemText(problem)];

function showing({ before, after, day }: PastDay, problem: string, go: Go) {
  const back = button("‹", "A trading day back", () => go(before));
  back.disabled = !before;
  return [
    el("strong", "Past day", { role: "status", title: `Everything as it was on ${longDay(day)}`, "aria-label": `Everything as it was on ${longDay(day)}` }),
    back,
    button("›", after ? "A trading day forward" : "To the latest day", () => go(after)),
    button("Back to today", "Or press Escape", () => go(null)),
    el("a", "?", { href: "/help.html#past", target: "_blank", title: "What's left out on a past day", "aria-label": "What's left out on a past day" }),
    problemText(problem),
  ];
}

/** `changed` is called once the page is to show another day; `stepped` when it came from a past one. */
export function makePastBar(box: HTMLElement, opener: HTMLElement, changed: (stepped: boolean) => void) {
  let request = 0;
  let session: PastDay | null = null;
  let choosing = false;

  function draw(problem = "") {
    document.body.classList.toggle("past", !!session);
    box.hidden = !session && !choosing;
    box.replaceChildren(...(choosing ? asking(session, problem, go, () => ask(false)) : session ? showing(session, problem, go) : []));
    if (choosing) box.querySelector("input")!.focus();
  }

  /** Opens the question which day to show, or puts it away. */
  function ask(on: boolean) {
    request++;
    choosing = on;
    draw();
  }

  function toLatest() {
    const stepped = pastDay() !== null;
    session = null;
    setPastDay(null);
    ask(false);
    if (stepped) changed(stepped);
  }

  /** Shows a day, or the latest with null. Where that day can't be shown the bar says why, and the page stays as it is. */
  async function go(day: string | null): Promise<void> {
    if (day === null) return toLatest();
    const mine = ++request;
    const found = await api<PastDay>(`past?day=${day}`).catch((error: Error) => error.message);
    if (mine !== request) return;
    if (typeof found === "string") {
      // Asked for through the address, the question opens with the reason in it.
      choosing ||= !session;
      return draw(found);
    }
    const stepped = pastDay() !== null;
    session = found;
    choosing = false;
    setPastDay(found.day);
    draw();
    changed(stepped);
  }

  opener.onclick = () => ask(!choosing);
  box.onkeydown = (event) => {
    if (event.key !== "Escape" || !choosing) return;
    // Only the question goes, not the past day behind it.
    event.stopPropagation();
    ask(false);
    opener.focus();
  };
  return { go };
}
