// The small icons of the chart's tools and the side panels, drawn on 16 by 16, and the buttons that show them.
import { el } from "./format.ts";

export const DRAWN = {
  bars: "M4.5 2.5v10M2 5h2.5M4.5 10.5H7M11.5 3.5v10M9 11h2.5M11.5 6H14",
  candles: "M4.5 1.5v3M4.5 10.5v3M2.5 4.5h4v6h-4zM11.5 3v3M11.5 11v3M9.5 6h4v5h-4z",
  closes: "M1.5 12l4-6 3.5 3.5 5.5-7",
  indicators: "M1.5 9c2-7 4.5-7 6.5-1.5s4.5 5.5 6.5-1.5M1.5 13.5h13",
  colours: "M8 1.8s-4.2 4.7-4.2 8a4.2 4.2 0 0 0 8.4 0c0-3.3-4.2-8-4.2-8zM5.9 10.2a2.2 2.2 0 0 0 1.9 2",
  compare: "M1.5 12.5c6 0 7-9 13-9M1.5 4.5c5 0 8 7 13 7",
  line: "M4 12l8-8M1.8 12.8a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0M11.4 3.2a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0",
  level: "M1 8h5.2M9.8 8H15M6.2 8a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0",
  ruler: "M1.8 11L11 1.8 14.2 5 5 14.2zM4.1 8.7l1.6 1.6M6.4 6.4l1.6 1.6M8.7 4.1l1.6 1.6",
  undo: "M5.5 2.5L2.5 5.5l3 3M2.5 5.5h7a4 4 0 0 1 0 8H6.5",
  clear: "M2.5 4.5h11M6 4.5V2.5h4v2M4 4.5l.7 9h6.6l.7-9",
  alerts: "M3 11.5h10M4.2 11.5V7a3.8 3.8 0 0 1 7.6 0v4.5M8 3.2V1.8M6.6 13.6a1.5 1.5 0 0 0 2.8 0",
  industry: "M2 13.5v-7l4 2.5v-2.5l4 2.5V3h4v10.5zM5 11.3h1M8 11.3h1M11.5 11.3h1",
  checklist: "M1.8 4l1.3 1.3 2.2-2.6M1.8 10.7l1.3 1.3 2.2-2.6M8 4.2h6.2M8 11h6.2",
  numbers: "M2 13.5V9h3v4.5M6.5 13.5V5.5h3v8M11 13.5V2h3v11.5",
  owners: "M3.4 5.2a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0M1.5 13.3c0-5 8.4-5 8.4 0M10 3.2a2.1 2.1 0 0 1 0 4.1M11.6 9.4c1.9.6 2.9 1.9 2.9 3.9",
  technical: "M1.5 12.5l3.6-4.2 2.6 2.2 6-7.2M10.2 3h3.6v3.6",
  news: "M2 2.8h9.5v10.4H3.4A1.4 1.4 0 0 1 2 11.8zM11.5 6H14v5.8a1.4 1.4 0 0 1-1.4 1.4h-1.1M4.3 5.6h5M4.3 8h5M4.3 10.4h3",
  notes: "M3 1.8h7l3 3v9.4H3zM5.4 6.8h5.2M5.4 9.2h5.2M5.4 11.6h3",
  market: "M1.8 8a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0-12.4 0M1.8 8h12.4M8 1.8c-3.6 3.6-3.6 8.8 0 12.4M8 1.8c3.6 3.6 3.6 8.8 0 12.4",
  bases: "M1.5 4c.6 9 9 9 9.6 0M11.1 4c.4 3 2.6 3 3.4 0",
  print: "M4.5 5.5v-4h7v4M4.5 11.5h-3v-6h13v6h-3M4.5 9.5h7v5h-7z",
};

export type Icon = keyof typeof DRAWN;

/** The drawing itself. */
export const drawn = (icon: Icon) => `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="${DRAWN[icon]}"/></svg>`;

/** Shows an icon on a button, which `title` names for the pointer and for readers. */
export function setIcon(button: HTMLElement, icon: Icon, title: string) {
  button.innerHTML = drawn(icon);
  button.title = title;
  button.setAttribute("aria-label", title);
}

export function iconButton(icon: Icon, title: string): HTMLButtonElement {
  const button = el("button", "", { type: "button" });
  setIcon(button, icon, title);
  return button;
}
