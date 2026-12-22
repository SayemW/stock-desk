// A button that opens a menu under it. The menu is a popover in the page; a click on one of its
// buttons or links does what it does and closes it.
import { $ } from "./dom.ts";

/** Where a menu goes: under its button, and within the window. */
export function menuPlace(button: { left: number; right: number; top: number; bottom: number }, menu: { width: number; height: number }, window: { width: number; height: number }) {
  const left = button.left + menu.width <= window.width ? button.left : Math.max(0, button.right - menu.width);
  const under = button.bottom + menu.height <= window.height || button.top < menu.height;
  return { left, top: under ? button.bottom : button.top - menu.height };
}

/** `opening` is called before each time the menu shows, to bring what it says up to date. */
export function makeMenu(buttonAt: string, menuAt: string, opening?: () => void) {
  const button = $<HTMLButtonElement>(buttonAt), menu = $(menuAt);
  const items = () => [...menu.querySelectorAll<HTMLElement>("button, a")].filter((item) => !item.hidden && !(item as HTMLButtonElement).disabled);
  menu.popover = "auto";
  menu.classList.add("menu");
  button.popoverTargetElement = menu;
  button.setAttribute("aria-haspopup", "menu");
  menu.addEventListener("beforetoggle", (event) => { if ((event as ToggleEvent).newState === "open") opening?.(); });
  menu.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState !== "open") return;
    const { left, top } = menuPlace(button.getBoundingClientRect(), menu.getBoundingClientRect(), { width: innerWidth, height: innerHeight });
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    items()[0]?.focus({ preventScroll: true });
  });
  menu.addEventListener("click", (event) => { if ((event.target as Element).closest("button, a")) menu.hidePopover(); });
  menu.addEventListener("keydown", (event) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!by) return;
    const all = items(), at = all.indexOf(document.activeElement as HTMLElement);
    all[(at + by + all.length) % all.length]?.focus();
    event.preventDefault();
  });
}
