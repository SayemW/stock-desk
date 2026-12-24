// The picker that puts a report in the table in place of the list.
import { lastScreenDates, setupScreens } from "./screen-list.ts";
import { readStocksOf } from "../shared/industry.ts";
import { REPORTS } from "../shared/reports.ts";
import { reportRow, ROW_MEASURES } from "../shared/report-rows.ts";
import type { Report, Row } from "../shared/types.ts";
import { evaluateScreen, scarce } from "./run-screen.ts";
import { describe } from "./screen-rules.ts";
import { goneFrom, readScreens, type SavedScreen } from "./stored-screens.ts";
import { api } from "./api.ts";
import { loadLater } from "./build.ts";
import { laterVolume } from "./day-volume.ts";
import { el } from "./format.ts";
import { enc } from "./kept.ts";

const KEPT = "report";

async function runScreen(screen: SavedScreen, active: () => boolean): Promise<Report & { scarce: string }> {
  const { id, name, rules } = screen, gone = goneFrom(screen, readScreens());
  if (!rules.length) throw new Error(gone);
  const result = await evaluateScreen(rules, ROW_MEASURES, active, [id]);
  const missing = [...scarce(result)].map((i) => rules[i]!), later = missing.map((rule) => laterVolume(rule.measure)).find(Boolean), few = missing.map(describe);
  const there = result.waiting && (await loadLater()).stillComing(result, rules);
  return { scarce: [gone, there || later || (few.length && `Hardly any stock has a figure for: ${few.join("; ")}`)].filter(Boolean).join(" · "), title: name, rows: result.rows.map(reportRow), asOf: result.asOf, covered: result.total, expected: result.expected ?? result.total, complete: !!result.asOf && !result.expected };
}

async function load(name: string, screen: ReturnType<ReturnType<typeof setupScreens>>, active: () => boolean): Promise<Report> {
  if (!screen) return api<Report>(`reports/${enc(name)}`);
  const report = await runScreen(screen, active);
  if (!active()) return report;
  if (report.asOf) lastScreenDates.set(screen.id, report.asOf);
  else lastScreenDates.delete(screen.id);
  document.dispatchEvent(new Event("screens-changed"));
  return report;
}

/** A group's or a sector's stocks: there are too many of these for all to be in the picker, so only the last one asked for is. */
function offerStocksOf(picker: HTMLSelectElement, report: string) {
  const about = readStocksOf(report);
  if (!about || [...picker.options].some((option) => option.value === report)) return;
  picker.querySelector("[data-stocks-of]")?.remove();
  picker.querySelector(":scope > option:last-of-type")!.after(el("option", about.name, { value: report, "data-stocks-of": "" }));
}

/** The line is cut short where there is no room; pointing at it shows the rest. */
const sayer = (title: HTMLElement) => (text: string, full = text) => {
  title.textContent = text;
  title.title = full;
  title.setAttribute("aria-label", full);
};

/** `own` are those that need no server: each fills the table itself and gives the line that says what it is. `again` where only its figures are newer. */
export function makeReports(picker: HTMLSelectElement, title: HTMLElement, show: (rows: Row[], column?: string, again?: boolean) => void, leave: () => void, own: Readonly<Record<string, (again: boolean) => string | Promise<string>>> = {}) {
  const findScreen = setupScreens(picker);
  let request = 0, isThere = false;
  const say = sayer(title);
  const close = () => {
    request++;
    picker.value = "";
    localStorage.removeItem(KEPT);
    say("");
  };
  /** Newer ratings are there. What is shown stays until its successor is, and where that can't be had. */
  const follow = () => { if (picker.value) void run(isThere); };
  const run = async (again = false) => {
    const name = picker.value;
    if (!name) { close(); return leave(); }
    localStorage.setItem(KEPT, name);
    const current = ++request;
    const screen = findScreen(name);
    if (!again) {
      isThere = false;
      if (!own[name]) show([]);
      say("Loading…");
    }
    try {
      const line = await own[name]?.(again);
      const report = line === undefined ? await load(name, screen, () => current === request) : null;
      if (current !== request) return;
      isThere = true;
      if (!report) return say(line!);
      show(report.rows, report.column, again);
      say(...caption(report, !!screen));
    } catch (error) {
      if (current !== request || again) return;
      show([]);
      say((error as Error).message);
    }
  };
  picker.onchange = () => run();
  return {
    close,
    /** What was in the table when the page was left, if it's still there. */
    reopen() {
      const kept = localStorage.getItem(KEPT) ?? "";
      offerStocksOf(picker, kept);
      picker.value = kept;
      if (picker.selectedOptions.length && picker.value) picker.dispatchEvent(new Event("change"));
      else picker.value = "";
    },
    open(name: string) {
      offerStocksOf(picker, name);
      picker.value = name;
      picker.dispatchEvent(new Event("change"));
    },
    /** Any report, or the one named. */
    showing: (name = picker.value) => name !== "" && picker.value === name,
    run,
    follow,
  };
}

/** What stands beside the name and the number of stocks: only what is out of the ordinary. The rest shows when pointed at. */
export function caption(report: Report & { scarce?: string }, screen: boolean): [string, string] {
  if (!report.asOf) return ["No prices yet", `${report.title}: no prices yet. Try again soon.`];
  const { covered, expected, eligible, complete } = report, part = `${covered} of ${expected}`;
  const coverage = screen ? `of ${complete ? covered : part} with prices` : eligible === undefined
        ? `in ${part} stocks`
        : `among ${eligible} with all required values · ${part} with prices`;
  const waiting = report.rows.filter((r) => r.awaiting).length;
  const without = waiting ? `${waiting} without the new figures yet` : "";
  // Said in the longer one too, as the line can be cut short.
  // On no evening do all stocks trade less than usual.
  const unknown = report.title === REPORTS["volume-leaders"] && covered && !report.rows.length ? laterVolume("volume") ?? "The day's volumes aren't known" : "";
  const more = [without, unknown, report.scarce].filter(Boolean);
  return [
    [complete ? "" : `Partial${covered < expected ? `: ${part} stocks` : ""}`, ...more].filter(Boolean).join(" · "),
    [`${report.title}: ${report.rows.length} found ${coverage}`, ...more, report.asOf].join(" · "),
  ];
}
