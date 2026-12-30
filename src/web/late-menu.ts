// A button among the chart's tools and the box it opens. What the box holds is only loaded when it opens.
import { loadLater } from "./build.ts";
import { el } from "./format.ts";
import { iconButton, type Icon } from "./icons.ts";
import { opensUnder, putUnder } from "./menu.ts";

type Later = Awaited<ReturnType<typeof loadLater>>;

/** `fill` makes what the box holds, each time it opens; `again` does it once more while it's open. */
export function lateMenu(place: HTMLElement, icon: Icon, { title, name, look = "" }: { title: string; name: string; look?: string }, fill: (all: Later, box: HTMLElement) => void) {
  const button = iconButton(icon, title), box = el("div", "", { class: `indicators ${look}`, role: "dialog", "aria-label": name });
  const again = () => {
    if (box.matches(":popover-open")) loadLater().then((all) => {
      fill(all, box);
      putUnder(button, box);
    }, () => {});
  };
  place.append(button, box);
  opensUnder(button, box);
  box.addEventListener("toggle", again);
  return { button, box, again };
}
