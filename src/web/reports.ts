// The picker that puts a report in the table in place of the list.
import type { Report, Row } from "../shared/types.ts";
import { api } from "./api.ts";

export function makeReports(picker: HTMLSelectElement, title: HTMLElement, show: (rows: Row[]) => void, leave: () => void) {
  const close = () => {
    picker.value = "";
    title.textContent = "";
  };
  picker.onchange = async () => {
    const name = picker.value;
    if (!name) {
      close();
      return leave();
    }
    title.textContent = "Loading…";
    try {
      const report = await api<Report>(`reports/${name}`);
      if (picker.value !== name) return;
      show(report.rows);
      title.textContent = report.asOf
        ? `${report.title}: ${report.rows.length} found in ${report.covered} of ${report.expected} stocks, prices to ${report.asOf}${report.complete ? "" : " (download not complete)"}`
        : `${report.title}: no prices to look at yet. Try again when the download is further on.`;
    } catch (error) {
      if (picker.value === name) title.textContent = (error as Error).message;
    }
  };
  return { close, showing: () => picker.value !== "" };
}
