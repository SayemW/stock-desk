// What the side panels are made of, so that they all look alike: sections, rows of figures, wide buttons.
import { el } from "./format.ts";

/** A name, its figure, and a class for the figure's colour. */
export type Line = readonly [name: string, value: string, className?: string];

export function figures(lines: readonly Line[]) {
  const list = el("dl");
  for (const [name, value, className] of lines) list.append(el("dt", name), el("dd", value, className ? { class: className } : {}));
  return list;
}

/** A heading and what stands under it. */
export const section = (title: string, ...under: HTMLElement[]) => [el("h3", title), ...under];

/** An action, as wide as the panel. */
export function wideButton(text: string, act: () => void) {
  const button = el("button", text, { type: "button", class: "wide" });
  button.onclick = act;
  return button;
}
