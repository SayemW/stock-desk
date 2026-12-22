// Says in one line over the table what was just done, with "Undo" for a while. For whatever changes or
// deletes something without asking first. The latest takes the place of the one before.
import { $ } from "./dom.ts";
import { el } from "./format.ts";

const WHILE = 20_000;
let timer: ReturnType<typeof setTimeout> | undefined;

let pending: (() => void) | undefined;
function finish() {
  const commit = pending;
  pending = undefined;
  commit?.();
}
window.addEventListener("pagehide", finish);

export function say(text: string, undo?: () => unknown, commit?: () => void) {
  finish();
  pending = commit;
  const line = $("#said"), away = () => line.replaceChildren();
  clearTimeout(timer);
  const said = el("span", text, { title: text });
  line.replaceChildren(said);
  if (undo) {
    const button = el("button", "Undo", { type: "button" });
    button.onclick = () => {
      pending = undefined;
      away();
      undo();
    };
    line.append(button);
  }
  timer = setTimeout(() => { away(); finish(); }, WHILE);
}
