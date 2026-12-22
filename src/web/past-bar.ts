// The bar across the page that says which past day it shows, and the way there and back.
import type { PastDay } from "../server/past.ts";
import { api } from "./api.ts";
import { el } from "./format.ts";
import { pastDay, setPastDay } from "./past.ts";

const longDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const button = (text: string, title: string, act: () => void) => {
  const made = el("button", text, { type: "button", title });
  made.onclick = act;
  return made;
};

/** `changed` is called once the page is to show another day; `stepped` when it came from a past one. */
export function makePastBar(box: HTMLElement, opener: HTMLElement, changed: (stepped: boolean) => void) {
  let request = 0;
  let session: PastDay | null = null;

  function chooser() {
    const input = el("input", "", { type: "date", "aria-label": "Day to show", max: session?.last ?? new Date().toISOString().slice(0, 10) });
    if (session) {
      input.value = session.day;
      input.min = session.first;
    }
    const form = el("form");
    form.append(input, el("button", "Show", { type: "submit" }));
    form.onsubmit = (event) => {
      event.preventDefault();
      if (input.value) void go(input.value);
    };
    return { form, input };
  }

  function draw(problem = "") {
    document.body.classList.toggle("past", !!session);
    box.hidden = false;
    const message = el("span", problem, { class: "problem", role: "alert" });
    if (!session) {
      const { form, input } = chooser();
      box.replaceChildren(el("span", "Show everything as it was on"), form, message, button("Cancel", "Stay with the latest prices", close));
      return input.focus();
    }
    const { before, after, day } = session;
    const back = button("‹", "A trading day back", () => void go(before));
    back.disabled = !before;
    const forward = after ? button("›", "A trading day forward", () => void go(after)) : button("›", "To the latest day", () => void go(null));
    box.replaceChildren(
      el("strong", `Everything as it was on ${longDay(day)}`, { role: "status" }), back, forward, chooser().form, message,
      el("a", "What's left out", { href: "/help.html#past", target: "_blank" }),
      button("Back to today", "Or press Escape", () => void go(null)),
    );
  }

  function close() {
    request++;
    box.hidden = true;
    box.replaceChildren();
  }

  /** Shows a day, or the latest with null. False if that day can't be shown, which the bar then says. */
  async function go(day: string | null): Promise<boolean> {
    const mine = ++request;
    const stepped = pastDay() !== null;
    if (day === null) {
      session = null;
      setPastDay(null);
      document.body.classList.remove("past");
      close();
      if (stepped) changed(stepped);
      return true;
    }
    const found = await api<PastDay>(`past?day=${day}`).catch((error: Error) => error.message);
    if (mine !== request) return true;
    if (typeof found === "string") {
      draw(found);
      return false;
    }
    session = found;
    setPastDay(found.day);
    draw();
    changed(stepped);
    return true;
  }

  opener.onclick = () => (box.hidden || session ? draw() : close());
  return { go };
}
