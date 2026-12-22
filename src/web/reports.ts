// The picker that puts a report in the table in place of the list.
import { lastScreenDates, setupScreens } from "./screens.ts";
import type { Report, Row } from "../shared/types.ts";
import { api } from "./api.ts";

export function makeReports(picker: HTMLSelectElement, title: HTMLElement, show: (rows: Row[]) => void, leave: () => void) {
  const findScreen = setupScreens(picker);
  let request = 0;
  const close = () => {
    request++;
    picker.value = "";
    title.textContent = "";
  };
  picker.onchange = async () => {
    const name = picker.value;
    if (!name) {
      close();
      return leave();
    }
    const current = ++request;
    const screen = findScreen(name);
    show([]);
    title.textContent = "Loading…";
    try {
      const path = screen ? `screen?rules=${encodeURIComponent(JSON.stringify(screen.rules))}` : `reports/${name}`;
      const report = await api<Report>(path);
      if (screen) report.title = screen.name;
      if (current !== request) return;
      if (screen) {
        if (report.asOf) lastScreenDates.set(screen.id, report.asOf);
        else lastScreenDates.delete(screen.id);
        document.dispatchEvent(new Event("screens-changed"));
      }
      show(report.rows);
      const coverage = report.eligible === undefined
        ? `in ${report.covered} of ${report.expected} stocks`
        : `among ${report.eligible} with all required values · ${report.covered} of ${report.expected} with prices`;
      title.textContent = report.asOf
        ? `${report.title}: ${report.rows.length} found ${coverage} · ${report.asOf}${report.complete ? "" : " (download not complete)"}`
        : `${report.title}: no prices to look at yet. Try again when the download is further on.`;
    } catch (error) {
      if (current === request) title.textContent = (error as Error).message;
    }
  };
  return { close, showing: () => picker.value !== "" };
}
