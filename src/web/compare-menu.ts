// The box to choose another stock in to compare with, and a button for each one chosen.
import { el } from "./format.ts";

export interface Chip { symbol: string; color: string; remove(): void }
type Search = (text: string) => Promise<{ symbol: string; name: string }[]>;

/** Returns what shows those chosen. */
export function fillCompare(list: HTMLElement, search: Search, add: (text: string) => Promise<void>) {
  const asks = "Compare with…";
  const input = el("input", "", { type: "search", placeholder: asks, "aria-label": "Compare with another stock or index", list: "compare-found" });
  const found = el("datalist", "", { id: "compare-found" }), chips = el("span");
  list.append(input, chips, found);

  async function suggest() {
    const text = input.value;
    input.placeholder = asks;
    const matches = text.trim() ? await search(text).catch(() => []) : [];
    if (input.value === text) found.replaceChildren(...matches.map((m) => new Option(m.name, m.symbol)));
  }
  input.oninput = () => void suggest();
  input.onchange = () => {
    const text = input.value.trim();
    input.value = "";
    if (text) add(text).catch((error: Error) => (input.placeholder = error.message));
  };

  return (chosen: readonly Chip[], isFull: boolean) => {
    chips.replaceChildren(...chosen.map(({ symbol, color, remove }) => {
      const chip = el("button", `${symbol} ×`, { type: "button", style: `color:${color}`, title: `Stop comparing with ${symbol}` });
      chip.onclick = remove;
      return chip;
    }));
    input.hidden = isFull;
  };
}
