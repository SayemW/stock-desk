// The search at the top: matches as you type, chosen with the arrows and Enter or by clicking.
import type { SymbolInfo } from "../shared/types.ts";
import { api } from "./api.ts";
import { el } from "./format.ts";
import { enc } from "./kept.ts";

export const findSymbols = (text: string) => api<SymbolInfo[]>(`search?q=${enc(text)}`);

export function makeSearchBox(input: HTMLInputElement, list: HTMLElement, pick: (symbol: string) => void) {
  let matches: SymbolInfo[] = [];
  let marked = 0;
  let latest = Promise.resolve();

  function show(found: SymbolInfo[]) {
    matches = found;
    marked = 0;
    draw();
  }

  function draw() {
    list.hidden = matches.length === 0;
    list.replaceChildren(...matches.map((match, i) => {
      const item = el("li", "", { "aria-selected": String(i === marked) });
      item.append(el("b", match.symbol), match.name);
      item.onmousedown = () => choose(match);
      return item;
    }));
  }

  function choose(match: SymbolInfo | undefined) {
    if (!match) return;
    input.value = "";
    input.blur();
    show([]);
    pick(match.symbol);
  }

  async function search() {
    const text = input.value;
    const found = text.trim() ? await findSymbols(text).catch(() => []) : [];
    if (input.value === text) show(found);
  }

  function mark(by: number) {
    marked = Math.max(0, Math.min(matches.length - 1, marked + by));
    draw();
  }

  input.oninput = () => (latest = search());
  input.onblur = () => (list.hidden = true);
  input.onkeydown = (event) => {
    // Typed faster than answered: Enter means what's typed now, not the matches still shown.
    if (event.key === "Enter") void latest.then(() => choose(matches[marked]));
    else if (event.key === "Escape") input.blur();
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      mark(event.key === "ArrowDown" ? 1 : -1);
      event.preventDefault();
    }
  };
}
