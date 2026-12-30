// What goes on paper: the whole table, or the chart with its header on one page. It's put together
// when printing starts, by a button or by the browser, and taken away afterwards.
import { holdSize, pictureOf, type OnPaper } from "./chart-picture.ts";
import { printedAsOf } from "./data-status.ts";
import { $ } from "./dom.ts";
import { newYork } from "../shared/calendar.ts";
import { dayText, el } from "./format.ts";

interface Sources {
  /** Every row of the table as it stands. */
  table(): HTMLTableElement;
  /** The chart as it stands. */
  chart(by: OnPaper): HTMLCanvasElement;
  /** Whether the chart on the screen has to keep its size, whatever happens to its place. */
  hold(on: boolean, by: OnPaper): void;
}

const ON_PAPER: OnPaper = { holdSize, pictureOf };

/** The width in pixels of the narrower usual sheet, Letter on its side, within its margins. */
const SHEET = 980;

/** How far a table must shrink for all its columns to fit on the sheet. */
export const shrink = (width: number) => (width > SHEET ? SHEET / width : 1);

/** A part of the page to put on paper too, without its controls. */
function copy(selector: string) {
  const part = $(selector).cloneNode(true) as HTMLElement;
  part.querySelectorAll("button, input").forEach((control) => control.remove());
  return part;
}

function chartSheet(chart: Sources["chart"]): HTMLElement[] {
  // Then the chart on the screen is still that of the stock or the day before.
  if ($("#chartside").classList.contains("waiting")) return [copy("#masthead"), el("p", "The chart wasn't there yet. Please print again.")];
  const picture = chart(ON_PAPER);
  return [copy("#masthead"), copy("#legend"), picture];
}

function tableSheet(table: () => HTMLTableElement): HTMLElement[] {
  const report = $<HTMLSelectElement>("#reports").value !== "";
  const list = $<HTMLSelectElement>("#lists").selectedOptions[0]?.text ?? "";
  const title = report ? $("#report-title").getAttribute("aria-label") ?? "" : `${list}: ${$("#row-count").textContent}`;
  // The prices' time alone doesn't say of which day it is.
  const printed = `Printed ${dayText(newYork(Date.now()).day)}`;
  return [el("h2", title), el("p", [printed, printedAsOf()].filter(Boolean).join(" · ")), table()];
}

export function setupPrinting({ table, chart, hold }: Sources) {
  let asked: "table" | "chart" | null = null;
  let paper: HTMLElement | null = null;
  const clear = () => {
    paper?.remove();
    paper = null;
  };
  const print = (what: "table" | "chart") => () => {
    asked = what;
    window.print();
    asked = null;
  };
  window.addEventListener("beforeprint", () => {
    clear();
    hold(true, ON_PAPER);
    // Printed from the browser's menu, it's what has more of the window.
    const what = asked ?? ($("#bottom").offsetHeight > $("#top").offsetHeight ? "table" : "chart");
    paper = el("div", "", { id: "paper", class: what });
    paper.append(...(what === "table" ? tableSheet(table) : chartSheet(chart)));
    document.body.append(paper);
    const rows = paper.querySelector("table");
    if (rows) paper.style.setProperty("--shrink", String(shrink(rows.offsetWidth)));
  });
  window.addEventListener("afterprint", () => {
    clear();
    hold(false, ON_PAPER);
  });
  $("#print-table").onclick = print("table");
  $("#print-chart").onclick = print("chart");
}
