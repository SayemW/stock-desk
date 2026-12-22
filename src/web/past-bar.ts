// The bar across the page that says which past day it shows, and the way there and back.
import type { PastDay } from "../server/past.ts";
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
  const input = el("input", "", { type: "date", "aria-label": "Day to show", max: session?.last ?? new Date().toISOString().slice(0, 10) });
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

/** While the page shows the latest: only the question which day to show. */
const asking = (problem: string, go: Go, cancel: () => void) =>
  [el("span", "Show everything as it was on"), chooser(null, go), problemText(problem), button("Cancel", "Stay with the latest prices", cancel)];

function showing(session: PastDay, problem: string, go: Go) {
  const { before, after, day } = session;
  const back = button("‹", "A trading day back", () => go(before));
  back.disabled = !before;
  return [
    el("strong", `Everything as it was on ${longDay(day)}`, { role: "status" }),
    back,
    button("›", after ? "A trading day forward" : "To the latest day", () => go(after)),
    chooser(session, go),
    problemText(problem),
    el("a", "What's left out", { href: "/help.html#past", target: "_blank" }),
    button("Back to today", "Or press Escape", () => go(null)),
  ];
}

/** `changed` is called once the page is to show another day; `stepped` when it came from a past one. */
export function makePastBar(box: HTMLElement, opener: HTMLElement, changed: (stepped: boolean) => void) {
  let request = 0;
  let session: PastDay | null = null;

  function draw(problem = "") {
    document.body.classList.toggle("past", !!session);
    box.hidden = false;
    box.replaceChildren(...(session ? showing(session, problem, go) : asking(problem, go, close)));
    if (!session) box.querySelector("input")!.focus();
  }

  function close() {
    request++;
    box.hidden = true;
    box.replaceChildren();
  }

  function toLatest() {
    const stepped = pastDay() !== null;
    session = null;
    setPastDay(null);
    document.body.classList.remove("past");
    close();
    if (stepped) changed(stepped);
  }

  /** Shows a day, or the latest with null. Where that day can't be shown the bar says why, and the page stays as it is. */
  async function go(day: string | null): Promise<void> {
    if (day === null) return toLatest();
    const mine = ++request;
    const found = await api<PastDay>(`past?day=${day}`).catch((error: Error) => error.message);
    if (mine !== request) return;
    if (typeof found === "string") return draw(found);
    const stepped = pastDay() !== null;
    session = found;
    setPastDay(found.day);
    draw();
    changed(stepped);
  }

  opener.onclick = () => (box.hidden || session ? draw() : close());
  return { go };
}
