// How the page is arranged: the table's height, the block beside the chart, and the timeframe.
// Each stays as it was left.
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

const isTimeframe = (value: string | null | undefined): value is Timeframe => value === "D" || value === "W" || value === "M";

/** The timeframe in use; `changed` is called when another is chosen. */
export function makeTimeframes(changed: () => void) {
  const saved = localStorage.getItem("timeframe");
  let timeframe: Timeframe = isTimeframe(saved) ? saved : "D";
  press("#timeframes", "t", timeframe);
  $("#timeframes").onclick = (event) => {
    const next = (event.target as HTMLElement).dataset.t;
    if (!isTimeframe(next)) return;
    timeframe = next;
    localStorage.setItem("timeframe", next);
    press("#timeframes", "t", next);
    changed();
  };
  return () => timeframe;
}
