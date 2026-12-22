// The panels that open at the side of the screen, one at a time, from the strip at its edge.
// A new panel is one entry in the list given to makePanels.
import type { History } from "../shared/types.ts";
import { rearranged } from "./parts.ts";
import { el } from "./format.ts";

/** What a panel is told about: the stock on the chart, and its prices once they're here. */
export interface Stock {
  symbol: string;
  history: History | null;
  /** Why there are no prices, when there will be none. */
  error?: string;
}

export interface Panel {
  id: string;
  title: string;
  /** Keep editors mounted when only the price history changes. */
  symbolOnly?: boolean;
  /** Not about the stock on the chart: not named after it, nor redrawn when it changes. */
  general?: boolean;
  /** Fills `root`, which is empty. Called when the panel opens and when the stock changes. */
  render(root: HTMLElement, stock: Stock): void | Promise<void>;
  /** Called when the panel is closed or another takes its place. */
  closed?(): void;
}

export function makePanels(strip: HTMLElement, box: HTMLElement, panels: Panel[]) {
  let stock: Stock = { symbol: "", history: null };
  let open = panels.find((p) => p.id === localStorage.getItem("panel"));

  function draw() {
    for (const button of strip.querySelectorAll<HTMLElement>("[data-panel]")) {
      button.setAttribute("aria-pressed", String(button.dataset.panel === open?.id));
    }
    box.hidden = !open;
    box.replaceChildren();
    if (!open) return;
    const head = el("header");
    const close = el("button", "×", { "aria-label": `Close ${open.title}`, title: "Close" });
    close.onclick = () => choose(undefined);
    head.append(el("h2", open.general ? open.title : `${open.title} · ${stock.symbol}`), close);
    const body = el("div");
    box.append(head, body);
    void open.render(body, stock);
  }

  function choose(panel: Panel | undefined) {
    if (open !== panel) open?.closed?.();
    open = panel;
    localStorage.setItem("panel", panel?.id ?? "");
    draw();
    rearranged();
  }

  const fold = strip.firstElementChild;
  for (const panel of panels) {
    const button = el("button", panel.title, { "data-panel": panel.id });
    button.onclick = () => choose(open === panel ? undefined : panel);
    strip.insertBefore(button, fold);
  }

  return {
    ids: panels.map((p) => p.id),
    /** The open one's id; empty with none open. */
    opened: () => open?.id ?? "",
    /** Opens it by its id; empty closes the open one. */
    choose: (id: string) => { if (id !== (open?.id ?? "")) choose(panels.find((p) => p.id === id)); },
    /** Draws the open panel again, whatever it's about: the page shows another day. */
    redraw: draw,
    refresh(id: string) {
      if (open?.id === id) draw();
    },
    show(next: Stock) {
      // Only once it's on screen: the first call is what draws a remembered panel.
      if (!box.hidden && (open?.general || (open?.symbolOnly && stock.symbol === next.symbol))) {
        stock = next;
        return;
      }
      stock = next;
      draw();
    },
  };
}
