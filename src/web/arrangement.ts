// The timeframe, which stays as it was left. The page's sizes are in parts.ts.
import { EVERY, type Every } from "../shared/intraday.ts";
import type { Timeframe } from "../shared/series.ts";
import { $, press } from "./dom.ts";
import { makeMenu } from "./menu.ts";
import { rearranged } from "./parts.ts";
import { pastDay } from "./past.ts";

/** Days, weeks or months, or the minutes in a bar. */
export type Frame = Timeframe | Every;
export const FRAMES: readonly Frame[] = ["D", "W", "M", ...EVERY];
const frameNamed = (name: string | null | undefined) => FRAMES.find((frame) => String(frame) === name);

/** What a timeframe shows as: a past day has only whole days. */
export const frameOn = (past: boolean, frame: Frame): Frame => (past && typeof frame === "number" ? "D" : frame);

const minutesText = (every: Every) => (every === 60 ? "1 h" : `${every} min`);

/** The timeframe in use; `changed` is called when another is chosen. */
export function makeTimeframes(changed: () => void) {
  let timeframe = frameNamed(localStorage.getItem("timeframe")) ?? "D";
  const inUse = () => frameOn(!!pastDay(), timeframe);
  const opener = $<HTMLButtonElement>("#minutes-button");
  function show() {
    const frame = inUse();
    press("#timeframes", "t", String(frame));
    opener.textContent = `${typeof frame === "number" ? minutesText(frame) : "Minutes"} ▾`;
    opener.setAttribute("aria-pressed", String(typeof frame === "number"));
    opener.disabled = !!pastDay();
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
  makeMenu("#minutes-button", "#minutes");
  show();
  $("#timeframes").onclick = (event) => choose((event.target as HTMLElement).dataset.t);
  /** `chosen` is also what a past day can't show. */
  return { inUse, show, choose, chosen: () => String(timeframe) };
}
