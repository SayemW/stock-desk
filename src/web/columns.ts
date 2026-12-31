import { PATTERN_MEASURE } from "../shared/patterns.ts";
import { goneLine, isGone } from "../shared/gone.ts";
import type { Measure } from "../shared/measure-types.ts";
import { MEASURES } from "../shared/measures.ts";

export interface Layout {
  visible: string[];
  locked: string[];
  /** Columns that are switched off now, to come back with what they show, and those that are gone until that has been said. */
  resting?: string[];
}
const defaults = ["symbol", "name", "combined", "strength12", "earnings", "price", "change", "volumeVsAverage", "marketValue", "description", "offHigh", "changeOver:12:m", "epsChange0", "salesChange0"];
export const choices = new Map(MEASURES.map(m => [m.period ? m.id + ":" + m.period.n + ":" + m.period.unit : m.id, m]));
choices.set("changeOver:12:m", { ...choices.get("changeOver:4:w")!, name: "Price change over 12 months", short: "1 year" });
/** The columns while the table's rows are industry groups. These can't be chosen. */
export const GROUP_COLUMNS: ReadonlyMap<string, Pick<Measure, "name" | "short" | "kind" | "unit" | "period">> = new Map([
  ["rank", { name: "Rank by strength over 6 months: 1 is the strongest", short: "Rank", kind: "number" }],
  ["group", { name: "Industry group", short: "Group", kind: "text" }],
  ["sector", { name: "Sector", short: "Sector", kind: "text" }],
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
export const ids = ["symbol", "name", ...choices.keys()];
export const label = (id: string) => choices.get(id)?.name ?? (id === "symbol" ? "Symbol" : "Company");

export function layout(raw: string | null): Layout {
  try {
    const saved = JSON.parse(raw ?? "null");
    if (Array.isArray(saved?.visible) && Array.isArray(saved.locked)) {
      const all = [...new Set<string>([...saved.visible, ...(Array.isArray(saved.resting) ? saved.resting : [])])];
      const visible = all.filter(id => ids.includes(id)), resting = all.filter(id => (id === PATTERN_MEASURE || isGone(id)) && !ids.includes(id));
      if (visible.includes("symbol")) return { visible, locked: visible.filter(id => saved.locked.includes(id)), ...(resting.length ? { resting } : {}) };
    }
  } catch { /* Fall back to the initial view. */ }
  return { visible: [...defaults], locked: ["symbol"] };
}

/** What the table goes without, in a line, and the columns once that has been said. */
export const goneColumns = ({ resting = [] }: Layout) => goneLine(resting, "the table goes on without that column");
export function withoutGone({ resting = [], ...view }: Layout): Layout {
  const rest = resting.filter((id) => !isGone(id));
  return { ...view, ...(rest.length ? { resting: rest } : {}) };
}

/** The same with one more column after those that name the stock, unless it's there already. */
export function withColumn(view: Layout, id?: string): Layout {
  if (!id || view.visible.includes(id)) return view;
  const after = Math.max(...view.visible.map((key, i) => (key === "symbol" || key === "name" || view.locked.includes(key) ? i : -1)));
  return { ...view, visible: view.visible.toSpliced(after + 1, 0, id) };
}
