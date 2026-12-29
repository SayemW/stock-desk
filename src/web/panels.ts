// The panels that open at the side of the screen, one at a time, from the strip at its edge.
// A new panel is one entry in the list given to makePanels.
import { isGroup } from "../shared/industry.ts";
import type { History } from "../shared/types.ts";
import { el } from "./format.ts";
import { drawn, type Icon } from "./icons.ts";
import { rearranged } from "./parts.ts";
import { loadLater } from "./build.ts";

/** What a panel is told about: the stock on the chart, and its prices once they're here. */
export interface Stock {
  symbol: string;
  history: History | null;
  /** Why there are no prices, when there will be none. */
  error?: string;
}

export interface Panel {
  /** Also the name of its icon. */
  id: Icon;
  title: string;
  /** Keep editors mounted when only the price history changes. */
  symbolOnly?: boolean;
  /** Not about the stock on the chart: not named after it, nor redrawn when it changes. */
  general?: boolean;
  /**
   * Fills `root`, which is empty. Called when the panel opens and when the stock changes. What it returns
   * is done once all is there: until then, or for a moment, the last stock's figures stay, pale.
   */
  render(root: HTMLElement, stock: Stock): void | Promise<void>;
  /** The open stock's price has moved, up to a few times a second: only what goes by it is written anew. */
  moved?(stock: Stock): void;
  /** Called when the panel is closed or another takes its place. */
  closed?(): void;
}

type Later = typeof import("./later.ts");

/** A panel whose script is fetched when it's first opened. */
export function later(panel: Pick<Panel, "id" | "title" | "general" | "symbolOnly">, pick: (all: Later) => Panel): Panel {
  let made: Panel | null = null;
  return {
    ...panel,
    async render(root, stock) {
      try {
        made ??= pick(await loadLater());
      } catch (error) {
        // After an update of the app the file has another name.
        root.replaceChildren(el("p", "This couldn't be loaded. Please reload the page."));
        throw error;
      }
      await made.render(root, stock);
    },
    moved: (stock) => made?.moved?.(stock),
    closed: () => made?.closed?.(),
  };
}

/** How long the figures of the stock before may stay, pale, in ms: longer than an answer usually takes, as nothing jumps then. */
const PATIENCE = 2000;

/**
 * Shows what `render` makes in place of what is in `box` under its header: at once if it's made at
 * once, and otherwise when it's done, or after a moment, with whatever it says by then.
 */
function replace(box: HTMLElement, render: (body: HTMLElement) => void | Promise<void>) {
  const before = [...box.children].filter((child) => child.tagName !== "HEADER"), at = box.scrollTop;
  // One that never got to be seen isn't worth keeping.
  for (const child of before) if (child.classList.contains("coming")) child.remove();
  const old = before.filter((child) => child.isConnected);
  const body = el("div", "", old.length ? { class: "coming" } : {});
  box.append(body);
  let shown = false;
  const show = () => {
    if (shown || !body.isConnected) return;
    shown = true;
    for (const child of old) child.remove();
    body.classList.remove("coming");
    if (old.length) box.scrollTop = at;
  };
  const done = render(body);
  if (!(done instanceof Promise)) return show();
  for (const child of old) child.classList.add("leaving");
  void done.finally(show);
  window.setTimeout(show, PATIENCE);
}

/** The panel's name, large, with the stock's symbol under it, and the button that closes it. */
function heading({ title, general }: Panel, symbol: string, close: () => void) {
  const head = el("header"), name = el("h2", title);
  const button = el("button", "×", { type: "button", "aria-label": `Close ${title}`, title: "Close" });
  button.onclick = close;
  // A group's index has no symbol to go by.
  if (!general && !isGroup(symbol)) name.append(el("small", symbol));
  head.append(name, button);
  return head;
}

function stripButton({ id, title }: Panel, press: () => void) {
  const button = el("button", "", { type: "button", "data-panel": id });
  button.innerHTML = drawn(id);
  button.append(title);
  button.onclick = press;
  return button;
}

export function makePanels(strip: HTMLElement, box: HTMLElement, panels: Panel[]) {
  let stock: Stock = { symbol: "", history: null };
  let open = panels.find((p) => p.id === localStorage.getItem("panel"));

  let waiting: number | undefined;
  const fill = () => replace(box, (body) => open?.render(body, stock));

  /** `same`: the open panel stays, and only what it's about changes. */
  function draw(same = false) {
    clearTimeout(waiting);
    for (const button of strip.querySelectorAll<HTMLElement>("[data-panel]")) {
      button.setAttribute("aria-pressed", String(button.dataset.panel === open?.id));
    }
    box.hidden = !open;
    if (!same) box.replaceChildren();
    if (!open) return;
    box.querySelector("header")?.remove();
    box.prepend(heading(open, stock.symbol, () => choose(undefined)));
    // Prices are on their way: they are worth waiting for a moment.
    if (same && !open.symbolOnly && !stock.history && !stock.error) {
      for (const child of box.querySelectorAll(":scope > div")) child.classList.add("leaving");
      waiting = window.setTimeout(fill, PATIENCE);
    } else fill();
  }

  function choose(panel: Panel | undefined) {
    if (open !== panel) open?.closed?.();
    open = panel;
    localStorage.setItem("panel", panel?.id ?? "");
    draw();
    rearranged();
  }

  const fold = strip.firstElementChild;
  for (const panel of panels) strip.insertBefore(stripButton(panel, () => choose(open === panel ? undefined : panel)), fold);

  return {
    ids: panels.map((p) => p.id),
    /** The open one's id; empty with none open. */
    opened: () => open?.id ?? "",
    /** Opens it by its id; empty closes the open one. */
    choose: (id: string) => { if (id !== (open?.id ?? "")) choose(panels.find((p) => p.id === id)); },
    /** Draws the open panel again, whatever it's about: the page shows another day. */
    redraw: () => draw(),
    refresh(id: string) {
      if (open?.id === id) draw(true);
    },
    moved: (history: History) => { if (history.symbol === stock.symbol) stock = { ...stock, history }; open?.moved?.(stock); },
    show(next: Stock) {
      // Only once it's on screen: the first call is what draws a remembered panel.
      if (!box.hidden && (open?.general || (open?.symbolOnly && stock.symbol === next.symbol))) {
        stock = next;
        return;
      }
      stock = next;
      draw(!box.hidden);
    },
  };
}
