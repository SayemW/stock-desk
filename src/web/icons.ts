// The small icons of the chart's tools, drawn on 16 by 16, and the buttons that show them.
import { el } from "./format.ts";

const DRAWN = {
  bars: "M4.5 2.5v10M2 5h2.5M4.5 10.5H7M11.5 3.5v10M9 11h2.5M11.5 6H14",
  candles: "M4.5 1.5v3M4.5 10.5v3M2.5 4.5h4v6h-4zM11.5 3v3M11.5 11v3M9.5 6h4v5h-4z",
  closes: "M1.5 12l4-6 3.5 3.5 5.5-7",
  indicators: "M1.5 9c2-7 4.5-7 6.5-1.5s4.5 5.5 6.5-1.5M1.5 13.5h13",
  colours: "M8 1.8s-4.2 4.7-4.2 8a4.2 4.2 0 0 0 8.4 0c0-3.3-4.2-8-4.2-8zM5.9 10.2a2.2 2.2 0 0 0 1.9 2",
  compare: "M1.5 12.5c6 0 7-9 13-9M1.5 4.5c5 0 8 7 13 7",
  line: "M4 12l8-8M1.8 12.8a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0M11.4 3.2a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0",
  level: "M1 8h5.2M9.8 8H15M6.2 8a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0",
  undo: "M5.5 2.5L2.5 5.5l3 3M2.5 5.5h7a4 4 0 0 1 0 8H6.5",
  clear: "M2.5 4.5h11M6 4.5V2.5h4v2M4 4.5l.7 9h6.6l.7-9",
  print: "M4.5 5.5v-4h7v4M4.5 11.5h-3v-6h13v6h-3M4.5 9.5h7v5h-7z",
};

/** Shows an icon on a button, which `title` names for the pointer and for readers. */
export function setIcon(button: HTMLElement, icon: keyof typeof DRAWN, title: string) {
  button.innerHTML = `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${DRAWN[icon]}"/></svg>`;
  button.title = title;
  button.setAttribute("aria-label", title);
}

export function iconButton(icon: keyof typeof DRAWN, title: string): HTMLButtonElement {
  const button = el("button", "", { type: "button" });
  setIcon(button, icon, title);
  return button;
}
