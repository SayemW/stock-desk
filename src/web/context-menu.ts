// The small menu that a right-click opens at the pointer, on touch a press held for a moment.
import { el } from "./format.ts";
import { arrows, menuPlace } from "./menu.ts";

/** How long a finger rests, and how far it may stray meanwhile, in pixels. */
const HELD = 500;
const STRAY = 10;

export interface Spot { x: number; y: number }

/** One line of the menu. It closes the menu, then acts. */
export function choice(text: string, act: (at: Spot) => void, icon?: Element): HTMLButtonElement {
  const button = el("button", "", { type: "button", role: "menuitem" });
  if (icon) button.append(icon);
  button.append(text);
  button.onclick = () => {
    const { left, top } = box?.getBoundingClientRect() ?? { left: 0, top: 0 };
    closeMenu();
    act({ x: left, y: top });
  };
  return button;
}

let box: HTMLElement | undefined;
/** What had the cursor before. */
let before: Element | null = null;

export function closeMenu() {
  if (!box?.matches(":popover-open")) return;
  // Hiding it takes the cursor out of the menu, so where it was is looked at first.
  const inside = box.contains(document.activeElement);
  box.hidePopover();
  if (inside && before instanceof HTMLElement) before.focus({ preventScroll: true });
}

/**
 * Not one that closes by itself: a right button let go, or a finger lifted, after the menu has opened
 * would count as a click beside it.
 */
function makeBox() {
  const made = el("div", "", { class: "menu", popover: "manual", role: "menu" });
  document.body.append(made);
  made.addEventListener("keydown", (event) => {
    if (event.key === "Tab") closeMenu();
    else arrows(made, event);
  });
  const outside = (event: Event) => { if (!made.contains(event.target as Node)) closeMenu(); };
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("wheel", outside, { capture: true, passive: true });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !made.matches(":popover-open")) return;
    closeMenu();
    // Used up, or it would also leave the past day.
    event.preventDefault();
    event.stopPropagation();
  }, true);
  window.addEventListener("blur", closeMenu);
  window.addEventListener("resize", closeMenu);
  return made;
}

/** Opens the menu with these lines in it, in place of any that is open. */
export function openMenu({ x, y }: Spot, label: string, lines: readonly HTMLElement[]) {
  closeMenu();
  box ??= makeBox();
  before = document.activeElement;
  box.setAttribute("aria-label", label);
  box.replaceChildren(...lines);
  // Where it last was, the edge of the window may squeeze it: its size is taken in the corner.
  box.style.left = box.style.top = "0px";
  box.showPopover();
  const { left, top } = menuPlace({ left: x, right: x, top: y, bottom: y }, box.getBoundingClientRect(), { width: innerWidth, height: innerHeight });
  box.style.left = `${left}px`;
  box.style.top = `${Math.max(0, top)}px`;
  box.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
}

/**
 * Calls `open` for a right-click on `target`, for the menu key, and for a finger held on it. Where `open`
 * gives false there is nothing to offer, and the browser shows its own menu.
 */
export function onMenu(target: HTMLElement, open: (at: Spot, on: Element) => boolean | void) {
  let held: ReturnType<typeof setTimeout> | undefined, from: Spot | null = null;
  const stop = () => { clearTimeout(held); from = null; };
  target.addEventListener("contextmenu", (event) => {
    stop();
    // The menu key comes without a place.
    const on = event.target as Element, { left, bottom } = on.getBoundingClientRect(), byKey = event.button !== 2 && !event.clientX && !event.clientY;
    if (open(byKey ? { x: left, y: bottom } : { x: event.clientX, y: event.clientY }, on) !== false) event.preventDefault();
  });
  // Safari on a phone sends no contextmenu.
  target.addEventListener("pointerdown", (event) => {
    stop();
    if (event.pointerType !== "touch" || !event.isPrimary) return;
    const at = from = { x: event.clientX, y: event.clientY }, on = event.target as Element;
    held = setTimeout(() => { from = null; open(at, on); }, HELD);
  }, true);
  target.addEventListener("pointermove", (event) => {
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > STRAY) stop();
  }, true);
  for (const end of ["pointerup", "pointercancel"]) target.addEventListener(end, stop, true);
}
