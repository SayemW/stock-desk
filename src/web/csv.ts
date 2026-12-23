// The table as a file for a spreadsheet.
import { layout } from "./columns.ts";
import { el } from "./format.ts";
import { columns, read, type Column, type Rated } from "./table-cells.ts";

// Keep numbers at source precision and label percentages in the header.
export function tableCsv(rows: Rated[], ids = layout(null).visible, COLUMNS: readonly Column[] = columns(ids)): string {
  const header = COLUMNS.map(c => (c.title + (c.percent ? " (%)" : "")).replace(/.*,.*/, t => '"' + t + '"')).join(",");
  const lines = rows.map(row => COLUMNS.map(c => {
    const value = read(row, c.key);
    if (value == null) return "";
    if (typeof value !== "string") return String(value);
    // Company names are external text. Keep formula-like strings literal in spreadsheets.
    const text = /^\s*[=+@-]/.test(value) ? "'" + value : value;
    return `"${text.replaceAll('"', '""')}"`;
  }).join(","));
  return [header, ...lines].join("\r\n") + "\r\n";
}

/** `day`: the past day that the page shows. */
export function saveCsv(rows: Rated[], fields: readonly Column[], day: string | null) {
  const file = new Blob(["\uFEFF", tableCsv(rows, undefined, [...fields, ...(rows.some((row) => row.flag) ? columns(["flag"]) : [])])], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  el("a", "", { href: url, download: `stock-desk${day ? `-${day}` : ""}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
