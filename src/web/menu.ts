// A button that opens a menu under it. The menu is a popover in the page; a click on one of its
// buttons or links does what it does and closes it.
import { $ } from "./dom.ts";

/** Where a menu goes: under its button, and within the window. */
export function menuPlace(button: { left: number; right: number; top: number; bottom: number }, menu: { width: number; height: number }, window: { width: number; height: number }) {
  const left = button.left + menu.width <= window.width ? button.left : Math.max(0, button.right - menu.width);
  const under = button.bottom + menu.height <= window.height || button.top < menu.height;
  return { left, top: under ? button.bottom : button.top - menu.height };
}

/** Once more where the menu has become larger. */
export function putUnder(button: HTMLElement, list: HTMLElement) {
  const { left, top } = menuPlace(button.getBoundingClientRect(), list.getBoundingClientRect(), { width: innerWidth, height: innerHeight });
  list.style.left = `${left}px`;
  list.style.top = `${top}px`;
}

/** Opens `list`, a popover, under its button and within the window. `opening` is called just before. */
export function opensUnder(button: HTMLButtonElement, list: HTMLElement, opening?: () => void) {
  list.popover = "auto";
  button.popoverTargetElement = list;
  list.addEventListener("beforetoggle", (event) => { if ((event as ToggleEvent).newState === "open") opening?.(); });
  list.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "open") putUnder(button, list);
  });
}

const itemsOf = (menu: HTMLElement) =>
  [...menu.querySelectorAll<HTMLElement>("button, a")].filter((item) => !item.hidden && !(item as HTMLButtonElement).disabled);

/** The arrow keys go from one line of a menu to the next, and around. */
export function arrows(menu: HTMLElement, event: KeyboardEvent) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!by) return;
  const all = itemsOf(menu), at = all.indexOf(document.activeElement as HTMLElement);
  all[(at + by + all.length) % all.length]?.focus();
  event.preventDefault();
}

/** `opening` is called before each time the menu shows, to bring what it says up to date. */
export function makeMenu(buttonAt: string, menuAt: string, opening?: () => void) {
  const button = $<HTMLButtonElement>(buttonAt), menu = $(menuAt);
  menu.classList.add("menu");
  button.setAttribute("aria-haspopup", "menu");
  opensUnder(button, menu, opening);
  menu.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState !== "open") return;
    itemsOf(menu)[0]?.focus({ preventScroll: true });
  });
  menu.addEventListener("click", (event) => { if ((event.target as Element).closest("button, a")) menu.hidePopover(); });
  menu.addEventListener("keydown", (event) => arrows(menu, event));
}
