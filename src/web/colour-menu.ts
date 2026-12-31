// What the chart's colours are chosen in.
import { OURS, type Own } from "./chart-colours.ts";
import { el } from "./format.ts";

const NAMES = { up: "Rising bars", down: "Falling bars", strength: "RS line" };
const KEYS = Object.keys(NAMES) as (keyof typeof NAMES)[];

export function fillColours(list: HTMLElement, colors: Own, choose: (next: Partial<Own>) => void) {
  const inputs = KEYS.map((key) => {
    const input = el("input", "", { type: "color", value: colors[key] });
    input.oninput = () => choose({ [key]: input.value });
    return input;
  });
  const back = el("button", "Back to ours", { type: "button" });
  back.onclick = () => {
    const { up, down, strength } = OURS;
    choose({ up, down, strength });
    inputs.forEach((input, i) => { input.value = OURS[KEYS[i]!]; });
  };
  list.replaceChildren(...inputs.map((input, i) => {
    const label = el("label");
    label.append(input, NAMES[KEYS[i]!]);
    return label;
  }), back);
}
