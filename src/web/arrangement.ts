// How the page is arranged: the table's height, the block beside the chart, and the timeframe.
// Each stays as it was left.
import { EVERY, type Every } from "../shared/intraday.ts";
import type { Timeframe } from "../shared/series.ts";
import { $, press } from "./dom.ts";
import { pastDay } from "./past.ts";

/** Says that the page is arranged another way, for the layout that is marked as the one in use. */
export const rearranged = () => void document.dispatchEvent(new Event("arrangement-changed"));

export function setSize(size: string) {
  document.body.dataset.size = size;
  localStorage.setItem("size", size);
  press("#sizes", "s", size);
  rearranged();
}

export function setFolded(folded: boolean) {
  document.body.classList.toggle("folded", folded);
  localStorage.setItem("folded", folded ? "1" : "");
  const button = $("#fold");
  button.textContent = folded ? "›" : "‹";
  button.title = folded ? "Show ratings and fiscal years" : "Fold ratings and fiscal years away";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-expanded", String(!folded));
  rearranged();
}

export function setupArrangement() {
  $("#sizes").onclick = (event) => {
    const size = (event.target as HTMLElement).dataset.s;
    if (size) setSize(size);
  };
  $("#fold").onclick = () => setFolded(!document.body.classList.contains("folded"));
  setSize(localStorage.getItem("size") ?? "small");
  setFolded(localStorage.getItem("folded") === "1");
}

/** Days, weeks or months, or the minutes in a bar. */
export type Frame = Timeframe | Every;
export const FRAMES: readonly Frame[] = ["D", "W", "M", ...EVERY];
const frameNamed = (name: string | null | undefined) => FRAMES.find((frame) => String(frame) === name);

/** What a timeframe shows as: a past day has only whole days. */
export const frameOn = (past: boolean, frame: Frame): Frame => (past && typeof frame === "number" ? "D" : frame);

/** The timeframe in use; `changed` is called when another is chosen. */
export function makeTimeframes(changed: () => void) {
  let timeframe = frameNamed(localStorage.getItem("timeframe")) ?? "D";
  const inUse = () => frameOn(!!pastDay(), timeframe);
  function show() {
    press("#timeframes", "t", String(inUse()));
    for (const button of document.querySelectorAll<HTMLButtonElement>("#timeframes button")) {
      button.disabled = !!pastDay() && typeof frameNamed(button.dataset.t) === "number";
    }
  }
  function choose(name: string | undefined) {
    const next = frameNamed(name);
    if (!next) return;
    timeframe = next;
    localStorage.setItem("timeframe", String(next));
    show();
    changed();
    rearranged();
  }
  show();
  $("#timeframes").onclick = (event) => choose((event.target as HTMLElement).dataset.t);
  /** `chosen` is also what a past day can't show. */
  return { inUse, show, choose, chosen: () => String(timeframe) };
}
