import { PATTERN_MEASURE } from "../shared/bases.ts";
import type { Measure } from "../shared/measure-types.ts";
import { MEASURES } from "../shared/measures.ts";
import { NAMES } from "../shared/names.ts";
import { el } from "./format.ts";
import { own } from "./keep.ts";

export interface Layout {
  visible: string[];
  locked: string[];
  /** Columns that are switched off now, to come back with what they show. */
  resting?: string[];
}
const defaults = ["symbol", "name", "combined", "strength12", "earnings", "industryRating", "price", "change", "volumeVsAverage", "marketValue", "description", "offHigh", "changeOver:12:m", "epsChange0", "salesChange0"];
export const choices = new Map(MEASURES.map(m => [m.period ? m.id + ":" + m.period.n + ":" + m.period.unit : m.id, m]));
choices.set("changeOver:12:m", { ...choices.get("changeOver:4:w")!, name: "Price change over 12 months", short: "1 year" });
/** The columns while the table's rows are industry groups. These can't be chosen. */
export const GROUP_COLUMNS: ReadonlyMap<string, Pick<Measure, "name" | "short" | "kind" | "unit" | "period">> = new Map([
  ["rank", { name: "Rank by strength over 6 months: 1 is the strongest", short: "Rank", kind: "number" }],
  ["group", { name: "Industry group", short: "Group", kind: "text" }],
  ["sector", { name: "Sector", short: "Sector", kind: "text" }],
  ["rating", { name: NAMES.industryRating.name, short: NAMES.industryRating.short, kind: "number" }],
  ["change", { name: "Change of the group's index on the day", short: "Change", kind: "number", unit: "%" }],
  ["yearChange", { name: "Its change since the year began", short: "This year", kind: "number", unit: "%" }],
  ["halfYearChange", { name: "Its change over 6 months", short: "6 months", kind: "number", unit: "%" }],
  ["weekAgo", { name: "Rank a week ago", short: "Rank 1 wk ago", kind: "number" }],
  ["quarterAgo", { name: "Rank 3 months ago", short: "Rank 3 mo ago", kind: "number" }],
  ["marketValue", { name: "Market value of its stocks together", short: "Mkt value", kind: "number", unit: "$" }],
  ["stocks", { name: "Stocks in the group", short: "Stocks", kind: "number" }],
  ["newHighs", { name: "Stocks at a new 52-week high", short: "New highs", kind: "number" }],
  ["newLows", { name: "Stocks at a new 52-week low", short: "New lows", kind: "number" }],
]);
const ids = ["symbol", "name", ...choices.keys()];
const label = (id: string) => choices.get(id)?.name ?? (id === "symbol" ? "Symbol" : "Company");

export function layout(raw: string | null): Layout {
  try {
    const saved = JSON.parse(raw ?? "null");
    if (Array.isArray(saved?.visible) && Array.isArray(saved.locked)) {
      const all = [...new Set<string>([...saved.visible, ...(Array.isArray(saved.resting) ? saved.resting : [])])];
      const visible = all.filter(id => ids.includes(id)), resting = all.filter(id => id === PATTERN_MEASURE && !ids.includes(id));
      if (visible.includes("symbol")) return { visible, locked: visible.filter(id => saved.locked.includes(id)), ...(resting.length ? { resting } : {}) };
    }
  } catch { /* Fall back to the initial view. */ }
  return { visible: [...defaults], locked: ["symbol"] };
}

/** The same with one more column after those that name the stock, unless it's there already. */
export function withColumn(view: Layout, id?: string): Layout {
  if (!id || view.visible.includes(id)) return view;
  const after = Math.max(...view.visible.map((key, i) => (key === "symbol" || key === "name" || view.locked.includes(key) ? i : -1)));
  return { ...view, visible: view.visible.toSpliced(after + 1, 0, id) };
}

function action(text: string, click: () => void, title = text) {
  const button = el("button", text, { title, "aria-label": title });
  button.onclick = click;
  return button;
}
function columnRow(id: string, draft: Layout, draw: () => void) {
  const { visible, locked } = draft;
  const row = el("div");
  const check = el("input", "", { type: "checkbox" });
  const name = el("label");
  name.append(check, " " + label(id));
  row.append(name);
  const i = visible.indexOf(id);
  check.checked = i >= 0;
  check.disabled = id === "symbol";
  check.onchange = () => {
    if (check.checked) visible.push(id);
    else {
      visible.splice(i, 1);
      draft.locked = locked.filter(k => k !== id);
    }
    draw();
  };
  if (i >= 0) {
    const pin = action(locked.includes(id) ? "Unlock" : "Lock", () => {
      draft.locked = locked.includes(id) ? locked.filter(k => k !== id) : [...locked, id];
      draw();
    });
    row.append(pin);
    for (const d of [-1, 1]) {
      const move = action(d < 0 ? "↑" : "↓", () => {
        visible.splice(i, 1);
        visible.splice(i + d, 0, id);
        draw();
      }, "Move " + label(id) + (d < 0 ? " up" : " down"));
      move.disabled = !visible[i + d];
      row.append(move);
    }
  }
  return row;
}

export function editColumns(current: Layout, apply: (next: Layout) => void) {
  let draft = structuredClone(current);
  const dialog = el("dialog", "", { id: "column-editor", "aria-label": "Table columns" });
  const rows = el("div");
  const search = el("input", "", { type: "search", placeholder: "Find a column", "aria-label": "Find a column" });
  function draw() {
    rows.replaceChildren();
    const { visible } = draft;
    for (const id of [...visible, ...ids.filter(k => !visible.includes(k))]) {
      if (!label(id).toLowerCase().includes(search.value.trim().toLowerCase())) continue;
      rows.append(columnRow(id, draft, draw));
    }
  }
  search.oninput = draw;
  dialog.append(search, rows, action("Reset", () => { draft = layout(null); search.value = ""; draw(); }),
    action("Cancel", () => dialog.close()), action("Save", () => {
      draft.visible = [...draft.visible.filter(k => draft.locked.includes(k)), ...draft.visible.filter(k => !draft.locked.includes(k))];
      try { own.setItem("stock-columns", JSON.stringify(draft)); }
      catch { return alert("Could not save columns in this browser."); }
      apply(draft);
      dialog.close();
    }));
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  draw();
  dialog.showModal();
}
