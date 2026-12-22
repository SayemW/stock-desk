// How the page is arranged: the table's height, the block beside the chart, and the timeframe.
// Each stays as it was left.
import { EVERY, type Every } from "../shared/intraday.ts";
import type { Timeframe } from "../shared/series.ts";
import { $, press } from "./dom.ts";

function setSize(size: string) {
  document.body.dataset.size = size;
  localStorage.setItem("size", size);
  press("#sizes", "s", size);
}

function setFolded(folded: boolean) {
  document.body.classList.toggle("folded", folded);
  localStorage.setItem("folded", folded ? "1" : "");
  const button = $("#fold");
  button.textContent = folded ? "›" : "‹";
  button.title = folded ? "Show ratings and fiscal years" : "Fold ratings and fiscal years away";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-expanded", String(!folded));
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
const FRAMES: Frame[] = ["D", "W", "M", ...EVERY];
const frameNamed = (name: string | null | undefined) => FRAMES.find((frame) => String(frame) === name);

/** The timeframe in use; `changed` is called when another is chosen. */
export function makeTimeframes(changed: () => void) {
  let timeframe = frameNamed(localStorage.getItem("timeframe")) ?? "D";
  press("#timeframes", "t", String(timeframe));
  $("#timeframes").onclick = (event) => {
    const next = frameNamed((event.target as HTMLElement).dataset.t);
    if (!next) return;
    timeframe = next;
    localStorage.setItem("timeframe", String(next));
    press("#timeframes", "t", String(next));
    changed();
  };
  return () => timeframe;
}
