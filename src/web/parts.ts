// The parts of the page that can be made smaller or put away. Each stays as it was left, over
// another stock and a reload. CSS has the size as --NAME-size, and the body the class NAME-away.
import { $ } from "./dom.ts";
import { own } from "./keep.ts";

export interface Part {
  /** In pixels, as it was dragged; null for as big as it usually is. */
  size: number | null;
  away: boolean;
}

const KEPT = "parts";
const NEW: Part = { size: null, away: false };

/** What is in the storage, without what isn't a part. */
export function readParts(raw: unknown): Record<string, Part> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw as Record<string, Partial<Part> | null>).flatMap(([name, part]) => {
    if (typeof part !== "object" || part === null) return [];
    const size = typeof part.size === "number" && part.size > 0 ? Math.round(part.size) : null;
    return [[name, { size, away: part.away === true }]];
  }));
}

function stored(): Record<string, Part> {
  try { return readParts(JSON.parse(own.getItem(KEPT) ?? "null")); }
  catch { return {}; }
}

/** Says that the page is arranged another way, for the layout that is marked as the one in use. */
export const rearranged = () => void document.dispatchEvent(new Event("arrangement-changed"));

const parts = new Map<string, { now: Part; show(): void }>();

/** Every part as it is now, by name. */
export const partsNow = (): Record<string, Part> => Object.fromEntries([...parts].map(([name, { now }]) => [name, { ...now }]));

/** Changes one part. Without `keep`, as while a line is still being dragged, it's only shown. */
export function setPart(name: string, change: Partial<Part>, keep = true) {
  const part = parts.get(name);
  if (!part) return;
  part.now = { ...part.now, ...change };
  part.show();
  if (!keep) return;
  // Another tab may have changed the others meanwhile.
  try { own.setItem(KEPT, JSON.stringify({ ...stored(), [name]: part.now })); }
  catch { /* It holds until the page is left. */ }
  rearranged();
}

function addPart(name: string, usual: Part, show: (now: Part) => void) {
  const part = { now: stored()[name] ?? usual, show: () => {
    document.body.classList.toggle(`${name}-away`, part.now.away);
    show(part.now);
  } };
  parts.set(name, part);
  part.show();
}

/**
 * A button that puts a part away and brings it back. `title` says what it does, first for a part that
 * is there; `signs` are what the button shows, likewise.
 */
export function canPutAway(name: string, button: HTMLElement, title: readonly [string, string], signs: readonly [string, string], away = false) {
  addPart(name, { size: null, away }, (now) => {
    button.textContent = signs[Number(now.away)]!;
    button.title = title[Number(now.away)]!;
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-expanded", String(!now.away));
  });
  button.onclick = () => setPart(name, { away: !parts.get(name)!.now.away });
}

export interface Line {
  name: string;
  line: HTMLElement;
  /** The way the pointer goes to make the part bigger. */
  grows: "up" | "left" | "right";
  /** Smaller than this it's put away, or stays so if it can't be. */
  least: number;
  most(): number;
  usual(): number;
  /** Only a size, without putting away. */
  stays?: boolean;
}

/** What a part becomes that is dragged to `size`. */
export function dragged(size: number, { least, stays }: Pick<Line, "least" | "stays">, most: number): Part {
  // Half the least size is the point of no return, so that a slip doesn't put a part away.
  if (!stays && size < least / 2) return { size: null, away: true };
  return { size: Math.round(Math.max(least, Math.min(size, most))), away: false };
}

const KEY_STEP = 24;

/** A line beside a part, which makes it bigger and smaller. A double click puts the part away and back. */
export function canDrag(of: Line) {
  const { name, line, grows, least, most, usual, stays } = of;
  const now = () => parts.get(name)!.now;
  const size = () => (now().away ? 0 : Math.max(least, Math.min(now().size ?? usual(), most())));
  addPart(name, NEW, () => {
    document.body.style.setProperty(`--${name}-size`, `${size()}px`);
    line.setAttribute("aria-valuenow", String(Math.round(size())));
  });
  /** Put away by dragging, it comes back as big as it was before. */
  const drag = (to: number, before: number | null, keep: boolean) => {
    const next = dragged(to, of, most());
    setPart(name, next.away ? { size: before, away: true } : next, keep);
  };
  const turn = () => { if (!stays) setPart(name, { away: !now().away }); };
  const along = (event: PointerEvent) => ({ up: -event.clientY, left: -event.clientX, right: event.clientX })[grows];

  line.tabIndex = 0;
  line.setAttribute("role", "separator");
  line.setAttribute("aria-orientation", grows === "up" ? "horizontal" : "vertical");
  line.onpointerdown = (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    line.focus({ preventScroll: true });
    line.setPointerCapture(down.pointerId);
    const from = along(down), start = size(), before = now().size;
    let moved = false;
    line.onpointermove = (event) => {
      const by = along(event) - from;
      // A click that trembles is no drag, and the first of a double click even less.
      if (!moved && Math.abs(by) < 3) return;
      moved = true;
      drag(start + by, before, false);
    };
    line.onpointerup = line.onpointercancel = () => {
      line.onpointermove = line.onpointerup = line.onpointercancel = null;
      if (moved) setPart(name, {});
    };
  };
  line.ondblclick = turn;
  line.onkeydown = (event) => {
    const bigger = { up: "ArrowUp", left: "ArrowLeft", right: "ArrowRight" }[grows];
    const smaller = { up: "ArrowDown", left: "ArrowRight", right: "ArrowLeft" }[grows];
    if (event.key === "Enter") turn();
    else if (event.key === bigger) drag(Math.max(least, size() + KEY_STEP), now().size, true);
    else if (event.key === smaller) drag(size() - KEY_STEP < least ? 0 : size() - KEY_STEP, now().size, true);
    else return;
    // The page's own arrow keys go to the next stock.
    event.preventDefault();
  };
  // The window has another size: what is kept stays, and is shown as far as there's room.
  window.addEventListener("resize", () => parts.get(name)!.show());
}

/** Where every part is given its line or button. */
export function setupParts() {
  const high = () => window.innerHeight, wide = () => window.innerWidth;
  canDrag({ name: "table", line: $("#table-line"), grows: "up", least: 90, usual: () => high() / 4, most: () => high() * 0.8 });
  canDrag({ name: "tree", line: $("#tree-line"), grows: "right", least: 120, usual: () => 190, most: () => wide() / 3 });
  canDrag({ name: "panel", line: $("#panel-line"), grows: "left", least: 200, usual: () => 250, most: () => wide() / 2, stays: true });
  canPutAway("block", $("#fold"), ["Put ratings and years away", "Show ratings and years"], ["‹", "›"]);
  canPutAway("charttools", $("#charttools-fold"), ["Put the chart's tools away", "Show the chart's tools"], ["›", "‹"]);
  canPutAway("strip", $("#strip-fold"), ["Put the side strip away", "Show the side strip"], ["›", "‹"]);
}
