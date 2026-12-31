// The search at the top: matches as you type, chosen with the arrows and Enter or by clicking.
import type { SymbolInfo } from "../shared/types.ts";
import { api } from "./api.ts";
import { el } from "./format.ts";
import { enc } from "./kept.ts";

export const findSymbols = (text: string) => api<SymbolInfo[]>(`search?q=${enc(text)}`);
/** The first search of a night fetches the list of the funds: begun before there's a letter to answer. */
const warm = () => void findSymbols("").catch(() => {});

function itemOf(match: SymbolInfo, marked: boolean, choose: (match: SymbolInfo) => void) {
  const item = el("li", "", { "aria-selected": String(marked) });
  item.append(el("b", match.symbol), el("span", match.name), ...(match.fund ? [el("small", match.fund)] : []));
  item.onmousedown = () => choose(match);
  return item;
}

/** What is likely meant by what's typed so far: with one letter only the stock that is called so. */
export const meant = (typed: string, found: readonly SymbolInfo[]) =>
  found.map((s) => s.symbol).slice(0, 3).filter((symbol) => typed.trim().length > 1 || symbol === typed.trim().toUpperCase());

/** `soon` hears which stocks may be picked next, while somebody is still typing. */
export function makeSearchBox(input: HTMLInputElement, list: HTMLElement, pick: (symbol: string) => void, soon: (symbols: string[]) => void) {
  let matches: SymbolInfo[] = [];
  let marked = 0;
  /** Counts up whenever what was asked for before no longer matters. */
  let turn = 0;
  let latest = Promise.resolve();

  function show(found: SymbolInfo[]) {
    matches = found;
    marked = 0;
    draw();
  }

  function draw() {
    list.hidden = matches.length === 0;
    list.replaceChildren(...matches.map((match, i) => itemOf(match, i === marked, choose)));
  }

  function choose(match: SymbolInfo | undefined) {
    if (!match) return;
    input.value = "";
    input.blur();
    pick(match.symbol);
  }

  async function search() {
    const text = input.value, mine = ++turn;
    const found = text.trim() ? await findSymbols(text).catch(() => []) : [];
    if (turn !== mine) return;
    show(found);
    soon(meant(text, found));
  }

  /** Typed faster than answered: Enter means what was typed then, unless more is typed or the search is left before it's found. */
  async function enter() {
    const mine = turn;
    await latest;
    if (turn === mine) choose(matches[marked]);
  }

  function mark(by: number) {
    marked = Math.max(0, Math.min(matches.length - 1, marked + by));
    draw();
  }

  input.oninput = () => (latest = search());
  input.onfocus = () => { if (input.value) latest = search(); else warm(); };
  input.onblur = () => {
    turn++;
    show([]);
  };
  input.onkeydown = (event) => {
    if (event.key === "Enter") void enter();
    else if (event.key === "Escape") input.blur();
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      mark(event.key === "ArrowDown" ? 1 : -1);
      event.preventDefault();
    }
  };
}
