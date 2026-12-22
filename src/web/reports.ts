// The picker that puts a report in the table in place of the list.
import { lastScreenDates, setupScreens } from "./screens.ts";
import type { Report, Row } from "../shared/types.ts";
import { evaluateScreen, scarce } from "./run-screen.ts";
import { describe } from "./screen-rules.ts";
import type { SavedScreen } from "./stored-screens.ts";
import { officialKey } from "../shared/measure-types.ts";
import { api } from "./api.ts";

const KEPT = "report";

async function runScreen({ id, name, rules }: SavedScreen, active: () => boolean): Promise<Report & { scarce: string }> {
  const columns = ["price", "change", "volumeVsAverage", "offHigh", "changeOver:12:m", "epsChange0", "salesChange0"];
  const result = await evaluateScreen(rules, columns, active, [id]);
  const official = officialKey("epsChange0");
  const rows = result.rows.map(({ symbol, name, values }) => {
    const number = (key: string) => typeof values[key] === "number" ? values[key] : null;
    return { symbol, name, price: number("price")!, change: number("change"), volumeVsAverage: number("volumeVsAverage"),
      offHigh: number("offHigh"), yearChange: number("changeOver:12:m"), epsChange: number("epsChange0"), salesChange: number("salesChange0"),
      ...(values.epsEstimated && { epsEstimated: true as const }), ...(official in values && { epsOfficial: number(official) }) };
  });
  const few = [...scarce(result)].map((i) => describe(rules[i]!));
  return { scarce: few.length ? `Hardly any stock has a figure for: ${few.join("; ")}` : "", title: name, rows, asOf: result.asOf, covered: result.total, expected: result.total, complete: !!result.asOf };
}

/** `own` are those that need no server: each fills the table itself and gives the line that says what it is. */
export function makeReports(picker: HTMLSelectElement, title: HTMLElement, show: (rows: Row[], column?: string) => void, leave: () => void, own: Readonly<Record<string, () => string>> = {}) {
  const findScreen = setupScreens(picker);
  let request = 0;
  // The line is cut short where there is no room; pointing at it shows the rest.
  const say = (text: string, full = text) => {
    title.textContent = text;
    title.title = full;
    title.setAttribute("aria-label", full);
  };
  const close = () => {
    request++;
    picker.value = "";
    localStorage.removeItem(KEPT);
    say("");
  };
  const run = async () => {
    const name = picker.value;
    if (!name) {
      close();
      return leave();
    }
    localStorage.setItem(KEPT, name);
    const current = ++request;
    if (own[name]) return say(own[name]());
    const screen = findScreen(name);
    show([]);
    say("Loading…");
    try {
      const report = screen ? await runScreen(screen, () => current === request) : await api<Report>(`reports/${name}`);
      if (current !== request) return;
      if (screen) {
        if (report.asOf) lastScreenDates.set(screen.id, report.asOf);
        else lastScreenDates.delete(screen.id);
        document.dispatchEvent(new Event("screens-changed"));
      }
      show(report.rows, report.column);
      say(...caption(report, !!screen));
    } catch (error) {
      if (current === request) say((error as Error).message);
    }
  };
  picker.onchange = run;
  return {
    close,
    /** What was in the table when the page was left, if it's still there. */
    reopen() {
      picker.value = localStorage.getItem(KEPT) ?? "";
      if (picker.selectedOptions.length && picker.value) picker.dispatchEvent(new Event("change"));
      else picker.value = "";
    },
    /** Any report, or the one named. */
    showing: (name = picker.value) => name !== "" && picker.value === name,
    run,
  };
}

/** What stands beside the name and the number of stocks: only what is out of the ordinary. The rest shows when pointed at. */
export function caption(report: Report & { scarce?: string }, screen: boolean): [string, string] {
  if (!report.asOf) return ["No prices yet", `${report.title}: no prices to look at yet. Try again when the download is further on.`];
  const coverage = screen ? `of ${report.covered} with prices` : report.eligible === undefined
        ? `in ${report.covered} of ${report.expected} stocks`
        : `among ${report.eligible} with all required values · ${report.covered} of ${report.expected} with prices`;
  const waiting = report.rows.filter((r) => r.awaiting).length;
  const without = waiting ? `${waiting} without the new figures yet` : "";
  return [
    [report.complete ? "" : "Partial", without, report.scarce].filter(Boolean).join(" · "),
    `${report.title}: ${report.rows.length} found ${coverage}${without && ` · ${without}`} · ${report.asOf}${report.complete ? "" : " (download not complete)"}`,
  ];
}
