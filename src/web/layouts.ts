// Arrangements of the page kept by name in this browser, and the part of the tree where one is chosen.
import { readIndicators, type Indicator } from "../shared/indicators.ts";
import { layout, type Layout as Columns } from "./columns.ts";
import { el } from "./format.ts";

const KEPT = "stock-layouts";

/** How the page is arranged, apart from what it shows. */
export interface Arrangement {
  /** The table's: small, half or full. */
  size: string;
  /** Whether the block beside the chart is folded away. */
  folded: boolean;
  /** The open side panel's id; empty with none open. */
  panel: string;
  timeframe: string;
  /** How the prices are drawn. */
  type: string;
  indicators: Indicator[];
  columns: Columns;
}
export interface Layout extends Arrangement { name: string }

/** The sizes, panels and so on that there are. */
export type Known = Record<"size" | "panel" | "timeframe" | "type", readonly string[]>;

/** What is in the storage, without what isn't a layout and without columns and indicators there no longer are. */
export function readLayouts(raw: string | null): Layout[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (!Array.isArray(saved)) return [];
    return (saved as (Partial<Layout> | null)[]).flatMap((one) => {
      if (typeof one?.name !== "string" || !one.name) return [];
      const { name, size, folded, panel, timeframe, type, indicators, columns } = one, text = (value: unknown) => (typeof value === "string" ? value : "");
      return [{ name, size: text(size), folded: folded === true, panel: text(panel), timeframe: text(timeframe), type: text(type),
        indicators: readIndicators(JSON.stringify(indicators ?? null)), columns: layout(JSON.stringify(columns ?? null)) }];
    });
  } catch {
    return [];
  }
}

/** What choosing a layout gives: a part that there no longer is stays as it is now. */
export function fitting(one: Arrangement, known: Known, now: Arrangement): Arrangement {
  const part = (key: keyof Known) => (known[key].includes(one[key]) ? one[key] : now[key]);
  const { folded, indicators, columns } = one;
  return { size: part("size"), panel: part("panel"), timeframe: part("timeframe"), type: part("type"), folded, indicators, columns };
}

export function sameArrangement(a: Arrangement, b: Arrangement): boolean {
  // Colours are given out in turn, and the order of the locks shows nowhere.
  const parts = ({ size, folded, panel, timeframe, type, indicators, columns: { visible, locked } }: Arrangement) =>
    JSON.stringify([size, folded, panel, timeframe, type, indicators.map(({ kind, values }) => [kind, values]), visible, [...locked].sort()]);
  return parts(a) === parts(b);
}

/** With the new one in its name's place, or last. */
export function withLayout(all: readonly Layout[], next: Layout): Layout[] {
  const at = all.findIndex((l) => l.name === next.name);
  return at < 0 ? [...all, next] : all.with(at, next);
}

interface Page {
  known: Known;
  now(): Arrangement;
  arrange(next: Arrangement): void;
}

/** Returns what to call when something of the arrangement may have changed. */
export function makeLayouts(tree: HTMLElement, page: Page) {
  let layouts = readLayouts(localStorage.getItem(KEPT));
  const box = el("div", "", { id: "layouts" });
  const search = tree.querySelector("input")!;
  tree.append(box);

  function keep(next: Layout[]) {
    try { localStorage.setItem(KEPT, JSON.stringify(next)); }
    catch { return alert("Could not save the layout in this browser."); }
    layouts = next;
    draw();
  }

  function save() {
    const name = prompt("Name of this layout: table size, side panel, columns, timeframe, chart type and indicators")?.trim();
    if (!name || (layouts.some((l) => l.name === name) && !confirm(`Replace the layout “${name}”?`))) return;
    keep(withLayout(layouts, { name, ...page.now() }));
  }

  function row(one: Layout, now: Arrangement) {
    const line = el("div"), choose = el("button", one.name, { title: one.name }), remove = el("button", "×", { title: `Delete ${one.name}`, "aria-label": `Delete ${one.name}` });
    const next = fitting(one, page.known, now);
    if (sameArrangement(next, now)) choose.setAttribute("aria-current", "true");
    choose.onclick = () => {
      page.arrange(fitting(one, page.known, page.now()));
      draw();
      // Drawing again replaced the button that was pressed.
      box.querySelector<HTMLElement>("[aria-current]")?.focus({ preventScroll: true });
    };
    remove.onclick = () => { if (confirm(`Delete the layout “${one.name}”?`)) keep(layouts.filter((l) => l !== one)); };
    line.append(choose, remove);
    return line;
  }

  function draw() {
    const query = search.value.trim().toLowerCase(), now = page.now();
    const found = layouts.filter((l) => `layouts ${l.name}`.toLowerCase().includes(query));
    const add = el("button", "Save layout…");
    add.onclick = save;
    const group = el("details");
    group.open = !!query || localStorage.getItem("layouts-folded") !== "1";
    group.append(el("summary", "Layouts"), ...found.map((l) => row(l, now)), ...(query ? [] : [add]));
    group.ontoggle = () => { if (!search.value) localStorage.setItem("layouts-folded", group.open ? "" : "1"); };
    box.replaceChildren(...(found.length || !query ? [group] : []));
  }

  search.addEventListener("input", draw);
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key !== KEPT && key !== null) return;
    layouts = readLayouts(newValue);
    draw();
  });
  draw();
  return draw;
}
