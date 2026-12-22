// Says in one line over the table what was just done, with "Undo" for a while. For whatever changes or
// deletes something without asking first. The latest takes the place of the one before.
import { $ } from "./dom.ts";
import { el } from "./format.ts";

const WHILE = 20_000;
let end = () => {};

/** `settled` is called once it can't be undone any more: after a while, or when something else was done. Not when the page is left before. */
export function say(text: string, undo?: () => unknown, settled = () => {}) {
  end();
  const line = $("#said"), away = () => {
    clearTimeout(timer);
    line.replaceChildren();
    end = () => {};
  };
  end = () => { away(); settled(); };
  const timer = setTimeout(end, WHILE);
  line.replaceChildren(el("span", text, { title: text }));
  if (!undo) return;
  const button = el("button", "Undo", { type: "button" });
  button.onclick = () => { away(); undo(); };
  line.append(button);
}
